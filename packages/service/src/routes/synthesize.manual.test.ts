/**
 * Tests for `POST /synthesize` as a manual trigger (0.21.0 Dev Plan task
 * 22; #247; Decisions 251(a), 254, 273(d), 275(c)): the 404 for a path
 * that is not a meta, persisting detection as Tier 2 does, lifting a
 * rejected meta, and the path-less selection, each queued `manual`.
 *
 * @module routes/synthesize.manual.test
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { acquireLock, releaseLock } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import { SynthesisQueue } from '../queue/index.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestLogger,
  makeTestWatcher,
} from './__testUtils.js';

const OLD = '2026-01-01T00:00:00.000Z';
const fresh = { architect: 'fresh', builder: 'fresh', critic: 'fresh' };
const EMPTY = computeStructureHash([]);

let root: string;
let app: FastifyInstance | undefined;
let queue: SynthesisQueue;
let logger: ReturnType<typeof makeTestLogger>;

beforeEach(() => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'synth-manual-')));
  logger = makeTestLogger();
  queue = new SynthesisQueue(logger);
});

afterEach(async () => {
  await app?.close();
  rmSync(root, { recursive: true, force: true });
});

/** Start the app over meta.json paths and other scope files. */
async function start(
  metaJsonPaths: string[] = [],
  files: string[] = [],
): Promise<FastifyInstance> {
  const watcher = makeTestWatcher(metaJsonPaths);
  // A meta.json walk sees the metas; a scope walk sees the files too.
  watcher.walk = (globs: string[]) =>
    Promise.resolve(
      globs.some((g) => g.endsWith('.meta/meta.json'))
        ? metaJsonPaths
        : [...metaJsonPaths, ...files],
    );
  const deps = makeTestDeps({ queue, logger, watcher });
  app = createTestApp(deps);
  await app.ready();
  return app;
}

async function synthesize(server: FastifyInstance, path?: string) {
  const res = await server.inject({
    method: 'POST',
    url: '/synthesize',
    payload: path === undefined ? {} : { path },
  });
  return { status: res.statusCode, body: res.json<Record<string, unknown>>() };
}

const read = (owner: string): MetaJson =>
  JSON.parse(
    readFileSync(join(owner, '.meta', 'meta.json'), 'utf8'),
  ) as MetaJson;

const origins = () => queue.items.map((e) => e.origin);

describe('POST /synthesize with a path', () => {
  it('answers 404 for a path with no meta.json, queues nothing', async () => {
    const server = await start();
    mkdirSync(join(root, 'bare', '.meta'), { recursive: true });
    for (const path of [join(root, 'missing'), join(root, 'bare')]) {
      const { status, body } = await synthesize(server, path);
      expect(status).toBe(404);
      expect(body.code).toBe('META_NOT_FOUND');
    }
    expect(queue.depth).toBe(0);
    expect(vi.mocked(logger.error)).not.toHaveBeenCalled();
  });

  it('queues a malformed meta.json, as before (Decision 251(a))', async () => {
    mkdirSync(join(root, 'broken', '.meta'), { recursive: true });
    writeFileSync(join(root, 'broken', '.meta', 'meta.json'), '{ nope');
    const { status, body } = await synthesize(
      await start(),
      join(root, 'broken'),
    );
    expect(status).toBe(202);
    expect(body).toMatchObject({ status: 'queued', owedPhase: null });
    expect(origins()).toEqual(['manual']);
    // The failure is logged, not swallowed.
    expect(vi.mocked(logger.warn)).toHaveBeenCalledTimes(1);
  });

  it('persists baselines, as Tier 2 does, even when it skips', async () => {
    const owner = join(root, 'pre021');
    const path = createTestMeta(owner, {
      _content: 'c',
      _builder: 'b',
      _generatedAt: OLD,
      _structureHash: EMPTY,
      _phaseState: fresh,
    });
    const { status, body } = await synthesize(await start([path]), owner);
    expect(status).toBe(200);
    expect(body.status).toBe('skipped');
    expect(read(owner)._inputs?.builder?.startedAt).toBe(OLD);
    expect(read(owner)._generatedAt).toBe(OLD);
  });

  it('lifts a rejected meta, persists the lift and queues it manual', async () => {
    const owner = join(root, 'rejected');
    const path = createTestMeta(owner, {
      _generatedAt: OLD,
      _structureHash: EMPTY,
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'e' },
      _emptyBrief: { attempts: 3, outputChars: 0 },
      _inputs: {
        architect: {
          steer: '',
          crossRefs: '',
          attemptedAt: OLD,
          childContent: {},
          crossRefContent: {},
        },
      },
    });
    const server = await start([path]);
    const { status, body } = await synthesize(server, owner);
    expect(status).toBe(202);
    expect(body).toMatchObject({ status: 'queued', owedPhase: 'architect' });
    expect(origins()).toEqual(['manual']);
    const after = read(owner);
    expect(after._error).toBeUndefined();
    expect(after._emptyBrief).toBeUndefined();
    expect(after._phaseState?.architect).toBe('pending');
    // GET /metas agrees with the answer (Decision 275(c)).
    const list = await server.inject({ method: 'GET', url: '/metas' });
    expect(
      list.json<{ metas: Array<{ owedPhase: string }> }>().metas[0].owedPhase,
    ).toBe('architect');
  });

  it('resets the attempt count when detection already lifted it (244)', async () => {
    const owner = join(root, 'edited');
    const file = join(owner, 'edited.md');
    const path = createTestMeta(owner, {
      _generatedAt: OLD,
      _structureHash: computeStructureHash([normalizePath(file)]),
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'e' },
      _emptyBrief: { attempts: 3, outputChars: 0 },
      _inputs: {
        architect: {
          steer: '',
          crossRefs: '',
          attemptedAt: OLD,
          childContent: {},
          crossRefContent: {},
        },
      },
    });
    // An own-file edit after the last attempt: detection lifts the
    // rejection but keeps the count; the manual trigger resets it.
    writeFileSync(file, 'edited');
    const server = await start([path], [normalizePath(file)]);
    const { body } = await synthesize(server, owner);
    expect(body).toMatchObject({ status: 'queued', owedPhase: 'architect' });
    expect(read(owner)._emptyBrief).toBeUndefined();
    expect(read(owner)._error).toBeUndefined();
  });

  it('persists nothing while another holder has the lock', async () => {
    const owner = join(root, 'locked');
    const path = createTestMeta(owner, {
      _content: 'c',
      _builder: 'b',
      _generatedAt: OLD,
      _structureHash: 'old structure',
      _phaseState: fresh,
    });
    const before = readFileSync(path, 'utf8');
    const metaDir = join(owner, '.meta');
    acquireLock(metaDir);
    try {
      const { body } = await synthesize(await start([path]), owner);
      expect(body).toMatchObject({ status: 'queued', owedPhase: 'architect' });
      expect(readFileSync(path, 'utf8')).toBe(before);
    } finally {
      releaseLock(metaDir);
    }
  });
});

describe('POST /synthesize without a path', () => {
  it('selects the Tier 2 hit, persists it and queues it manual', async () => {
    const owner = join(root, 'tier2');
    const path = createTestMeta(owner, {
      _content: 'c',
      _builder: 'b',
      _generatedAt: OLD,
      _structureHash: 'old structure',
      _phaseState: fresh,
    });
    const { status, body } = await synthesize(await start([path]));
    expect(status).toBe(202);
    expect(body).toMatchObject({
      path: normalizePath(join(owner, '.meta')),
      owedPhase: 'architect',
    });
    expect(origins()).toEqual(['manual']);
    expect(read(owner)._phaseState?.architect).toBe('pending');
  });
});

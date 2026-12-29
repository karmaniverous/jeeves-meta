/**
 * Tests for `POST /synthesize` with a path (#247; Decisions 254, 273(d),
 * 275(c)): it lifts a rejected meta, and writes nothing while another holds
 * the lock.
 *
 * @module routes/synthesize.manual.test
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { acquireLock, releaseLock } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import { SynthesisQueue } from '../queue/index.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { makeTestLogger } from '../test/spyLogger.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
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
  it(
    'lifts a rejected meta, persists the lift and queues it manual',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A manual trigger on a meta the architect gave up on does nothing.',
      },
    },
    async () => {
      const owner = join(root, 'rejected');
      const path = createTestMeta(owner, {
        _generatedAt: OLD,
        _structureHash: EMPTY,
        _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
        _error: {
          step: 'architect',
          code: 'EMPTY_BRIEF_REJECTED',
          message: 'e',
        },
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
        list.json<{ metas: { owedPhase: string }[] }>().metas[0].owedPhase,
      ).toBe('architect');
    },
  );

  it(
    'persists nothing while another holder has the lock',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A manual trigger writes to a meta that is being rebuilt, over what the rebuild saved.',
      },
    },
    async () => {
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
        expect(body).toMatchObject({
          status: 'queued',
          owedPhase: 'architect',
        });
        expect(readFileSync(path, 'utf8')).toBe(before);
      } finally {
        releaseLock(metaDir);
      }
    },
  );
});

/**
 * Tests for the sequence guard at the routes (0.21.0 Dev Plan task 37;
 * Decisions 242, 250, 282(f)): `POST /synthesize` for a path a sequence
 * holds persists nothing and answers `alreadyQueued`, and the path-less
 * selections (`POST /synthesize`, `GET /preview`) skip guarded metas.
 *
 * @module routes/synthesize.guard.test
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import { SynthesisQueue } from '../queue/index.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestLogger,
  makeTestWatcher,
} from './__testUtils.js';

const OLD = '2026-01-01T00:00:00.000Z';
const fresh = { architect: 'fresh', builder: 'fresh', critic: 'fresh' };

let root: string;
let app: FastifyInstance | undefined;
let queue: SynthesisQueue;

beforeEach(() => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'synth-guard-')));
  queue = new SynthesisQueue(makeTestLogger());
});

afterEach(async () => {
  await app?.close();
  rmSync(root, { recursive: true, force: true });
});

/**
 * A fully fresh meta whose structure hash is out of date, so change
 * detection would invalidate its architect and write it.
 */
function changedMeta(name: string): { owner: string; path: string } {
  const owner = join(root, name);
  const path = createTestMeta(owner, {
    _content: 'c',
    _builder: 'b',
    _generatedAt: OLD,
    _structureHash: 'old structure',
    _phaseState: fresh,
  });
  return { owner, path };
}

async function start(metaJsonPaths: string[]): Promise<FastifyInstance> {
  const watcher = makeTestWatcher(metaJsonPaths);
  app = createTestApp(makeTestDeps({ queue, watcher }));
  await app.ready();
  return app;
}

describe('the sequence guard at the routes', () => {
  it('answers alreadyQueued for a guarded path and persists nothing', async () => {
    const { owner, path } = changedMeta('held');
    const before = readFileSync(path, 'utf8');
    const server = await start([path]);
    queue.guard.enter(join(owner, '.meta'));
    const res = await server.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: owner },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({
      status: 'queued',
      // The stored state owes nothing; detection did not run.
      owedPhase: null,
      queuePosition: 0,
      alreadyQueued: true,
    });
    expect(readFileSync(path, 'utf8')).toBe(before);
    expect(queue.depth).toBe(0);
  });

  it('answers the stored owed phase for a guarded path', async () => {
    const owner = join(root, 'owing');
    const path = createTestMeta(owner, {
      _content: 'c',
      _builder: 'b',
      _generatedAt: OLD,
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    const server = await start([path]);
    queue.guard.enter(owner);
    const res = await server.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: owner },
    });
    expect(res.json()).toMatchObject({ owedPhase: 'critic' });
  });

  it('skips a guarded meta in the path-less selection', async () => {
    const { owner, path } = changedMeta('held');
    const before = readFileSync(path, 'utf8');
    const server = await start([path]);
    queue.guard.enter(owner);
    const synth = await server.inject({
      method: 'POST',
      url: '/synthesize',
      payload: {},
    });
    expect(synth.json()).toMatchObject({ status: 'skipped' });
    expect(readFileSync(path, 'utf8')).toBe(before);
    const preview = await server.inject({ method: 'GET', url: '/preview' });
    expect(preview.json()).toEqual({
      message: 'No stale metas found. Nothing to synthesize.',
    });

    // Without the guard, both find it.
    queue.guard.leave(owner);
    const open = await server.inject({ method: 'GET', url: '/preview' });
    expect(open.json()).toHaveProperty('path');
  });
});

/**
 * Tests for POST /synthesize — enqueue synthesis requests.
 *
 * @module routes/synthesize.test
 */

import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { SynthesisQueue } from '../queue/index.js';
import {
  createTestApp,
  createTestMeta,
  makeFailingTestWatcher,
  makeTestDeps,
  makeTestLogger,
  makeTestWatcher,
} from './__testUtils.js';

const synthRoot = join(
  tmpdir(),
  `jeeves-meta-synthesize-${Date.now().toString()}`,
);

/** An owner with a meta.json (a path that is not one answers 404). */
function owner(name: string): string {
  createTestMeta(join(synthRoot, name));
  return join(synthRoot, name);
}

describe('POST /synthesize', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
    rmSync(synthRoot, { recursive: true, force: true });
  });

  it('enqueues synthesis for a valid path', async () => {
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);
    const deps = makeTestDeps({ queue });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: join(owner('target'), '.meta') },
    });

    expect(res.statusCode).toBe(202);
    const body = res.json<{
      status: string;
      path: string;
      queuePosition: number;
      alreadyQueued: boolean;
    }>();

    expect(body.status).toBe('queued');
    expect(body.path).toBe(join(synthRoot, 'target', '.meta'));
    expect(body.queuePosition).toBe(0);
    expect(body.alreadyQueued).toBe(false);
    expect(queue.items).toHaveLength(1);
  });

  it('normalizes owner path to .meta path', async () => {
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);
    const deps = makeTestDeps({ queue });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: owner('owner-dir') },
    });

    expect(res.statusCode).toBe(202);
    const body = res.json<{ status: string; path: string }>();
    expect(body.status).toBe('queued');
    expect(body.path).toMatch(/[/\\]owner-dir[/\\]\.meta$/);
    expect(queue.items).toHaveLength(1);
  });

  it('preserves path already ending in .meta', async () => {
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);
    const deps = makeTestDeps({ queue });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: join(owner('dir'), '.meta') },
    });

    expect(res.statusCode).toBe(202);
    const body = res.json<{ status: string; path: string }>();
    expect(body.status).toBe('queued');
    expect(body.path).toBe(join(synthRoot, 'dir', '.meta'));
    expect(queue.items).toHaveLength(1);
  });

  it('returns queue position', async () => {
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);
    queue.enqueue('/meta/first');
    queue.enqueue('/meta/second');

    const deps = makeTestDeps({ queue });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: owner('third') },
    });

    const body = res.json<{ queuePosition: number }>();
    // /meta/third is 3rd item — FIFO, position 2
    expect(body.queuePosition).toBe(2);
  });

  it('returns already-queued status for duplicate path', async () => {
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);

    const deps = makeTestDeps({ queue });
    app = createTestApp(deps);
    await app.ready();

    const dup = owner('dup');
    await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: dup },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: dup },
    });

    const body = res.json<{
      status: string;
      alreadyQueued: boolean;
    }>();

    expect(body.status).toBe('queued');
    expect(body.alreadyQueued).toBe(true);
  });

  it('discovers stalest candidate when no path provided', async () => {
    const owner = join(synthRoot, 'stale');
    const metaJsonPath = createTestMeta(owner, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 86400_000).toISOString(),
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);

    const deps = makeTestDeps({
      queue,
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: {},
    });

    expect(res.statusCode).toBe(202);
    const body = res.json<{ status: string; path: string }>();
    expect(body.status).toBe('queued');
    expect(body.path).toContain('stale');
  });

  it('skips disabled metas during auto-select but honors explicit path', async () => {
    const ownerStale = join(synthRoot, 'disabled-stale');
    const metaJsonPath = createTestMeta(ownerStale, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 86400_000).toISOString(),
      _disabled: true,
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);

    const deps = makeTestDeps({
      queue,
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    // Auto-select: disabled meta must be skipped.
    const resAuto = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: {},
    });
    expect(resAuto.statusCode).toBe(200);
    const bodyAuto = resAuto.json<{ status: string }>();
    expect(bodyAuto.status).toBe('skipped');
    expect(queue.depth).toBe(0);

    // Explicit path: manual trigger still works on disabled metas.
    const resExplicit = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: ownerStale },
    });
    expect(resExplicit.statusCode).toBe(202);
    const bodyExplicit = resExplicit.json<{ status: string; path: string }>();
    expect(bodyExplicit.status).toBe('queued');
    expect(bodyExplicit.path).toContain('disabled-stale');
    expect(queue.items).toHaveLength(1);
  });

  it('recomputes invalidation instead of trusting cached _phaseState (#160)', async () => {
    // Create a meta that looks fully fresh in _phaseState but has a stale
    // structure hash (simulating new files added to scope).
    const owner = join(synthRoot, 'stale-hash');
    createTestMeta(owner, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      _content: '# Old synthesis',
      _builder: 'Old brief',
      _feedback: 'Old feedback',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
      _structureHash: 'outdated-hash-value',
      _phaseState: {
        architect: 'fresh',
        builder: 'fresh',
        critic: 'fresh',
      },
    });

    // The watcher returns a file list that will produce a DIFFERENT structure
    // hash than the one stored in meta.json.
    const metaDir = join(owner, '.meta');
    const watcher = makeTestWatcher([
      join(metaDir, 'meta.json').replace(/\\/g, '/'),
      join(owner, 'new-file.md').replace(/\\/g, '/'),
    ]);
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);

    const deps = makeTestDeps({ queue, watcher });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: owner },
    });

    // Queued, not skipped: detection finds the structure hash changed.
    expect(res.statusCode).toBe(202);
    const body = res.json<{ status: string; owedPhase: string | null }>();
    expect(body.status).toBe('queued');
    expect(body.owedPhase).toBe('architect');
    expect(queue.items).toHaveLength(1);
  });

  it('returns 503 when watcher unreachable and no path provided', async () => {
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);

    const deps = makeTestDeps({
      queue,
      watcher: makeFailingTestWatcher(),
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: {},
    });

    expect(res.statusCode).toBe(503);
    const body = res.json<{ code: string }>();
    expect(body.code).toBe('META_WATCHER_UNAVAILABLE');
  });
});

/**
 * #248 re-check (0.21.0 Dev Plan task 24; Decisions 237, 253, 258): for
 * the same meta, `GET /metas`, `GET /metas/:path`, `/queue` (pending and
 * automatic) and `/status` (`nextPhase`) report the same owed phase, and
 * a write through an actor is seen by the surfaces that read the cache.
 *
 * @module routes/statusAgreement.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';
import type { RouteDeps } from './index.js';

const T = '2026-11-01T00:00:00.000Z';
const fresh = { architect: 'fresh', builder: 'fresh', critic: 'fresh' };
const error = (step: string, code: string) => ({ step, code, message: 'm' });

/** Owner → meta.json: one of each kind of owed phase. */
const CORPUS: Record<string, Record<string, unknown>> = {
  // A failed builder with no brief owes the architect (Decision 284(b)).
  nobrief: { _generatedAt: T, _error: error('builder', 'TIMEOUT') },
  // A failed builder with a brief is retried.
  retried: {
    _generatedAt: T,
    _builder: 'b',
    _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
    _error: error('builder', 'TIMEOUT'),
  },
  // Fully fresh, due for the architect (architectEvery).
  periodic: {
    _generatedAt: T,
    _content: 'c',
    _builder: 'b',
    _phaseState: fresh,
    _synthesisCount: 10,
  },
  critic: {
    _generatedAt: T,
    _content: 'c',
    _builder: 'b',
    _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
  },
  // Rejected: owes nothing.
  rejected: {
    _generatedAt: T,
    _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
    _error: error('architect', 'EMPTY_BRIEF_REJECTED'),
  },
  quiet: { _generatedAt: T, _content: 'c', _builder: 'b', _phaseState: fresh },
};

let root: string;
let app: FastifyInstance;
let deps: RouteDeps;

beforeEach(async () => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'agree-')));
  const paths = Object.entries(CORPUS).map(([owner, meta]) =>
    createTestMeta(join(root, owner), meta),
  );
  deps = makeTestDeps({ watcher: makeTestWatcher(paths) });
  app = createTestApp(deps);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

const owner = (metaPath: string): string =>
  normalizePath(metaPath).split('/').at(-2) ?? '';

async function get<T>(url: string): Promise<T> {
  const res = await app.inject({ method: 'GET', url });
  expect(res.statusCode).toBe(200);
  return res.json<T>();
}

/** Owner → owedPhase, from each surface. */
async function surfaces() {
  for (const name of Object.keys(CORPUS)) {
    deps.queue.enqueue(join(root, name, '.meta'));
  }
  const list = await get<{ metas: Array<{ path: string; owedPhase: string }> }>(
    '/metas',
  );
  const queue = await get<{
    pending: Array<{ path: string; owedPhase: string | null }>;
    automatic: Array<{ path: string; owedPhase: string }>;
  }>('/queue');
  const status = await get<{
    health: { nextPhase: { path: string; phase: string } | null };
  }>('/status');
  const byOwner = <E extends { path: string }>(
    items: E[],
    pick: (e: E) => string | null,
  ) => Object.fromEntries(items.map((e) => [owner(e.path), pick(e)]));
  return {
    metas: byOwner(list.metas, (m) => m.owedPhase),
    pending: byOwner(queue.pending, (p) => p.owedPhase),
    automatic: byOwner(queue.automatic, (a) => a.owedPhase),
    automaticOrder: queue.automatic.map((a) => owner(a.path)),
    next: status.health.nextPhase,
  };
}

describe('#248: the status surfaces agree', () => {
  it('report the same owed phase for every meta', async () => {
    const s = await surfaces();
    expect(s.metas).toEqual({
      nobrief: 'architect',
      retried: 'builder',
      periodic: 'architect',
      critic: 'critic',
      rejected: null,
      quiet: null,
    });
    expect(s.pending).toEqual(s.metas);
    for (const [name, phase] of Object.entries(s.automatic))
      expect(phase).toBe(s.metas[name]);
    expect(Object.keys(s.automatic).sort()).toEqual(
      Object.entries(s.metas)
        .filter(([, p]) => p !== null)
        .map(([n]) => n)
        .sort(),
    );
    expect(s.next).toMatchObject({ phase: s.automatic[s.automaticOrder[0]] });
    expect(owner(s.next!.path)).toBe(s.automaticOrder[0]);
    for (const name of Object.keys(CORPUS)) {
      const detail = await get<{ owedPhase: string | null }>(
        `/metas/${encodeURIComponent(join(root, name))}`,
      );
      expect(detail.owedPhase).toBe(s.metas[name]);
    }
  });

  it('see a manual lift through the cache (GET /metas and /queue)', async () => {
    await surfaces(); // warm the cache
    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: join(root, 'rejected') },
    });
    expect(res.json()).toMatchObject({ owedPhase: 'architect' });
    const s = await surfaces();
    expect(s.metas.rejected).toBe('architect');
    expect(s.pending.rejected).toBe('architect');
    expect(s.automatic.rejected).toBe('architect');
  });
});

/**
 * Tests that `GET /preview` is a forecast (0.21.0 Dev Plan task 20;
 * Decisions 253, 259, 269, 271): change detection then the rule, nothing
 * persisted, delta files from the builder's last start, and a path-less
 * call that runs the selection function as a dry run.
 *
 * @module routes/preview.forecast.test
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import { computeStructureHash } from '../structureHash.js';
import { createTestApp, createTestMeta, makeTestDeps } from './__testUtils.js';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';
const fresh = { architect: 'fresh', builder: 'fresh', critic: 'fresh' };

let root: string;
let app: FastifyInstance | undefined;

beforeEach(() => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'preview-forecast-')));
});

afterEach(async () => {
  await app?.close();
  rmSync(root, { recursive: true, force: true });
});

/** Start the app over metas, the scope walk returning `scope` as well. */
async function start(metaJsonPaths: string[], scope: string[] = []) {
  const watcher = {
    walk: vi
      .fn()
      .mockResolvedValueOnce(metaJsonPaths)
      .mockResolvedValue([...metaJsonPaths, ...scope]),
    registerRules: vi.fn().mockResolvedValue(undefined),
    scan: vi.fn().mockResolvedValue({ points: [], cursor: null }),
  };
  app = createTestApp(makeTestDeps({ watcher }));
  await app.ready();
}

/** A scope file with a fixed mtime. */
function file(owner: string, name: string, mtime: string): string {
  const path = normalizePath(join(owner, name));
  mkdirSync(owner, { recursive: true });
  writeFileSync(path, 'content');
  utimesSync(path, new Date(mtime), new Date(mtime));
  return path;
}

async function preview(url: string) {
  const res = await app!.inject({ method: 'GET', url });
  expect(res.statusCode).toBe(200);
  return res.json<Record<string, unknown>>();
}

/** A meta built in 0.21: its builder started at `startedAt`. */
const built = (scope: string[], startedAt: string) => ({
  _content: 'c',
  _builder: 'b',
  _generatedAt: T0,
  _structureHash: computeStructureHash(scope),
  _phaseState: fresh,
  _inputs: {
    builder: { startedAt, childContent: {}, crossRefContent: {} },
  },
});

describe('GET /preview as a forecast', () => {
  it('forecasts an own-file edit and persists nothing', async () => {
    const owner = join(root, 'edited');
    const edited = file(owner, 'a.md', T2);
    const metaJson = createTestMeta(owner, built([edited], T1));
    const before = readFileSync(metaJson, 'utf8');
    await start([metaJson], [edited]);

    const body = await preview(`/preview?path=${encodeURIComponent(owner)}`);
    expect(body).toMatchObject({
      owedPhase: 'builder',
      phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
      inputStatus: { scopeEdited: true, childContentChanged: false },
      architectWillRun: false,
    });
    expect(readFileSync(metaJson, 'utf8')).toBe(before);
  });

  it('counts delta files from the builder’s last start', async () => {
    const owner = join(root, 'delta');
    const between = file(owner, 'between.md', T1); // after T0, before T2
    const after = file(owner, 'after.md', '2026-11-04T00:00:00.000Z');
    const metaJson = createTestMeta(owner, built([between, after], T2));
    await start([metaJson], [between, after]);

    const body = await preview(`/preview?path=${encodeURIComponent(owner)}`);
    expect(body.scope).toMatchObject({
      deltaCount: 1,
      deltaFiles: [{ path: after, action: 'modified' }],
    });
  });

  it('computes a missing baseline in memory, not on disk', async () => {
    const owner = join(root, 'pre021');
    const metaJson = createTestMeta(owner, {
      ...built([], T0),
      _inputs: undefined,
    });
    const before = readFileSync(metaJson, 'utf8');
    await start([metaJson]);

    const body = await preview(`/preview?path=${encodeURIComponent(owner)}`);
    expect(body.owedPhase).toBeNull();
    expect(readFileSync(metaJson, 'utf8')).toBe(before);
  });

  it('names the rule’s reason (architectEvery)', async () => {
    const owner = join(root, 'periodic');
    const metaJson = createTestMeta(owner, {
      ...built([], T0),
      _synthesisCount: 10,
    });
    await start([metaJson]);

    const body = await preview(`/preview?path=${encodeURIComponent(owner)}`);
    expect(body).toMatchObject({
      owedPhase: 'architect',
      architectInvalidators: ['architectEvery'],
      architectReason: 'periodic refresh',
    });
  });

  it('without a path, forecasts the Tier 2 hit as a dry run', async () => {
    const owner = join(root, 'tier2');
    const metaJson = createTestMeta(owner, {
      ...built([], T1),
      _structureHash: 'old structure',
    });
    const before = readFileSync(metaJson, 'utf8');
    await start([metaJson]);

    const body = await preview('/preview');
    expect(body).toMatchObject({
      path: normalizePath(join(owner, '.meta')),
      owedPhase: 'architect',
      architectInvalidators: ['structureHash'],
    });
    expect(readFileSync(metaJson, 'utf8')).toBe(before);
  });

  it('names a lifted rejection as the architect’s reason', async () => {
    const owner = join(root, 'lifted');
    const edited = file(owner, 'a.md', T2);
    const metaJson = createTestMeta(owner, {
      // A brief from an earlier build, so the rule adds no firstRun.
      _builder: 'an earlier brief',
      _generatedAt: T0,
      _structureHash: computeStructureHash([edited]),
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'e' },
      _inputs: {
        architect: {
          steer: '',
          crossRefs: '',
          attemptedAt: T1,
          childContent: {},
          crossRefContent: {},
        },
      },
    });
    await start([metaJson], [edited]);

    const body = await preview(`/preview?path=${encodeURIComponent(owner)}`);
    expect(body).toMatchObject({
      owedPhase: 'architect',
      architectWillRun: true,
      architectReason: 'rejection lifted',
      architectInvalidators: ['rejectionLifted'],
      inputStatus: { scopeEdited: true },
    });
  });
});

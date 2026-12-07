/**
 * Tests that `GET /metas` and `GET /metas/:path` show the stored phase
 * state with the owed phase from the owed-phase rule (Decisions 253, 258,
 * 284(b)), and the `errorCode` field and exact-match filter (Decisions 234,
 * 251(b)).
 *
 * @module routes/metas.rule.test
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

const T = '2026-12-01T00:00:00.000Z';

/** Stored state of a rejected meta. */
const rejectedState = {
  architect: 'failed',
  builder: 'stale',
  critic: 'stale',
};

let root: string;
let app: FastifyInstance;

/** Owner name → meta.json content. */
const metas: Record<string, Record<string, unknown>> = {
  // A failed builder with no brief: stored builder failed, owes the architect.
  nobrief: {
    _generatedAt: T,
    _error: { step: 'builder', code: 'TIMEOUT', message: 'timeout' },
  },
  rejected: {
    _generatedAt: T,
    _phaseState: rejectedState,
    _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'e' },
  },
  retrying: {
    _generatedAt: T,
    _phaseState: rejectedState,
    _error: { step: 'architect', code: 'EMPTY_BRIEF', message: 'e' },
  },
  clean: { _generatedAt: T },
};

beforeEach(async () => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'metas-rule-')));
  const paths = Object.entries(metas).map(([owner, meta]) =>
    createTestMeta(join(root, owner), meta),
  );
  app = createTestApp(makeTestDeps({ watcher: makeTestWatcher(paths) }));
  await app.ready();
});

afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

/** GET /metas items by owner name. */
async function list(
  query = '',
): Promise<Record<string, Record<string, unknown>>> {
  const res = await app.inject({ method: 'GET', url: `/metas${query}` });
  expect(res.statusCode).toBe(200);
  const body = res.json<{ metas: Array<Record<string, unknown>> }>();
  return Object.fromEntries(
    body.metas.map((m) => [String(m.path).split('/').at(-2) ?? '', m]),
  );
}

describe('GET /metas through the rule', () => {
  it('shows the stored phase state and the rule’s owed phase', async () => {
    const items = await list();
    expect(items.nobrief).toMatchObject({
      phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
      owedPhase: 'architect',
    });
    expect(items.rejected).toMatchObject({
      phaseState: rejectedState,
      owedPhase: null,
    });
    expect(items.retrying.owedPhase).toBe('architect');
  });

  it('reports errorCode by default, null without an error', async () => {
    const items = await list();
    expect(items.rejected.errorCode).toBe('EMPTY_BRIEF_REJECTED');
    expect(items.nobrief.errorCode).toBe('TIMEOUT');
    expect(items.clean.errorCode).toBeNull();
  });

  it('filters by an exact errorCode', async () => {
    expect(Object.keys(await list('?errorCode=EMPTY_BRIEF'))).toEqual([
      'retrying',
    ]);
    expect(Object.keys(await list('?errorCode=EMPTY_BRIEF_REJECTED'))).toEqual([
      'rejected',
    ]);
    expect(await list('?errorCode=NOPE')).toEqual({});
  });

  it('returns the default fields, errorCode included', async () => {
    const items = await list();
    expect(Object.keys(items.clean).sort()).toEqual(
      [
        'path',
        'depth',
        'emphasis',
        'stalenessSeconds',
        'lastSynthesized',
        'hasError',
        'errorCode',
        'locked',
        'disabled',
        'architectTokens',
        'builderTokens',
        'criticTokens',
        'phaseState',
        'owedPhase',
      ].sort(),
    );
  });

  it('projects errorCode with fields=', async () => {
    const items = await list('?fields=path,errorCode');
    expect(items.rejected).toEqual({
      path: expect.any(String) as string,
      errorCode: 'EMPTY_BRIEF_REJECTED',
    });
  });
});

describe('GET /metas/:path through the rule', () => {
  it.each([
    [
      'nobrief',
      { architect: 'fresh', builder: 'failed', critic: 'stale' },
      'architect',
    ],
    ['rejected', rejectedState, null],
  ] as const)('%s shows %o, owes %s', async (owner, stored, owed) => {
    const url = `/metas/${encodeURIComponent(join(root, owner))}`;
    const res = await app.inject({ method: 'GET', url });
    expect(res.json()).toMatchObject({ phaseState: stored, owedPhase: owed });
  });
});

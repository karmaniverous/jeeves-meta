/**
 * Tests that `/preview`'s architect reasons agree with its owed phase
 * (review of 0.21.0 Dev Plan task 20): a failed architect the rule
 * retries is named, a lifted rejection is named only when no architect
 * input explains it, and an architect saved pending by an earlier change
 * or a manual trigger is named as such.
 *
 * @module routes/preview.reasons.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hashCrossRefs, hashText } from '../inputs/hash.js';
import { normalizePath } from '../normalizePath.js';
import { computeStructureHash } from '../structureHash.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';

const T = '2026-11-01T00:00:00.000Z';
const EMPTY = computeStructureHash([]);
const failedArchitect = {
  architect: 'failed',
  builder: 'stale',
  critic: 'stale',
} as const;
/** The architect's record: it ran with no steer and no `_crossRefs`. */
const architectRecord = {
  architect: {
    steer: hashText(undefined),
    crossRefs: hashCrossRefs(undefined),
    attemptedAt: T,
    childContent: {},
    crossRefContent: {},
  },
};

let root: string;
let app: FastifyInstance | undefined;

beforeEach(() => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'preview-reasons-')));
});

afterEach(async () => {
  await app?.close();
  rmSync(root, { recursive: true, force: true });
});

async function preview(meta: Record<string, unknown>) {
  const owner = join(root, 'm');
  const path = createTestMeta(owner, meta);
  app = createTestApp(makeTestDeps({ watcher: makeTestWatcher([path]) }));
  await app.ready();
  const res = await app.inject({
    method: 'GET',
    url: `/preview?path=${encodeURIComponent(owner)}`,
  });
  return res.json<Record<string, unknown>>();
}

describe('/preview architect reasons', () => {
  it('names the retry of a failed architect', async () => {
    const body = await preview({
      _builder: 'an earlier brief',
      _generatedAt: T,
      _structureHash: EMPTY,
      _phaseState: failedArchitect,
      _error: { step: 'architect', code: 'TIMEOUT', message: 'timeout' },
      _inputs: architectRecord,
    });
    expect(body).toMatchObject({
      owedPhase: 'architect',
      architectWillRun: true,
      architectReason: 'retrying a failed architect',
      architectInvalidators: ['failedRetry'],
    });
  });

  it('names an architect change, not the lift it caused', async () => {
    const body = await preview({
      _builder: 'an earlier brief',
      _steer: 'a new steer',
      _generatedAt: T,
      _structureHash: EMPTY,
      _phaseState: failedArchitect,
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'e' },
      _inputs: architectRecord,
    });
    expect(body).toMatchObject({
      owedPhase: 'architect',
      architectWillRun: true,
      architectInvalidators: ['steer'],
      architectReason: 'steer changed',
    });
  });

  it('names an architect left pending by an earlier change', async () => {
    const body = await preview({
      _builder: 'an earlier brief',
      _generatedAt: T,
      _structureHash: EMPTY,
      // Saved as pending by Tier 2 or a manual trigger; never failed.
      _phaseState: { architect: 'pending', builder: 'stale', critic: 'stale' },
      _inputs: architectRecord,
    });
    expect(body).toMatchObject({
      owedPhase: 'architect',
      architectWillRun: true,
      architectReason: 'invalidated earlier, not yet run',
      architectInvalidators: ['pending'],
    });
  });
});

/**
 * NO_OUTPUT and unknown token counts in the phases, through the real
 * executor and a fake gateway (0.21.0 Dev Plan task 34; Decisions 282(c),
 * 292(c)).
 *
 * @module orchestrator/noOutput.gateway.test
 */

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import { resolvePhaseState } from '../phaseState/index.js';
import {
  makePhaseHarness,
  PHASE_CONFIG,
  type PhaseHarness,
  spawnedPhases,
} from '../test/phaseHarness.js';

let h: PhaseHarness;

/** A session that ends with no output file and no text. */
const silent = { session: () => ({ status: 'done', totalTokens: 8 }) };

beforeEach(() => {
  h = makePhaseHarness();
});

afterEach(() => {
  h.cleanup();
});

describe('NO_OUTPUT', () => {
  it('fails the architect without counting towards rejection', async () => {
    h.write({
      _emptyBrief: { attempts: 2, outputChars: 0 },
      _error: { step: 'architect', code: 'EMPTY_BRIEF', message: 'empty' },
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
    });
    const { result } = await h.run(silent);

    expect(result.phases[0]?.result.error?.code).toBe('NO_OUTPUT');
    const meta = h.stored();
    expect(meta._error).toMatchObject({ step: 'architect', code: 'NO_OUTPUT' });
    // Neither counted nor reset, and with emptyBriefRetries 3 not rejected.
    expect(meta._emptyBrief).toEqual({ attempts: 2, outputChars: 0 });
    expect(meta._inputs?.architect).toBeDefined();
    // Retried normally: the rule owes the failed architect again.
    expect(resolvePhaseState(meta, PHASE_CONFIG).owedPhase).toBe('architect');
  });

  it('fails the builder the same way', async () => {
    h.write({
      _builder: 'brief',
      _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
    });
    const { gateway } = await h.run(silent);
    expect(spawnedPhases(gateway)).toEqual(['BUILDER']);
    expect(h.stored()._error).toMatchObject({
      step: 'builder',
      code: 'NO_OUTPUT',
    });
  });
});

describe('a phase with no token count (Decision 292(c))', () => {
  it('leaves the last known count unchanged', async () => {
    h.write({ _architectTokens: 500 });
    await h.run({ output: 'brief', session: () => ({ status: 'done' }) });
    const meta = h.stored();
    expect(meta._builder).toBe('brief');
    expect(meta._architectTokens).toBe(500);
  });

  it('records a reported count', async () => {
    h.write({ _architectTokens: 500 });
    await h.run({
      output: 'brief',
      session: () => ({ status: 'done', totalTokens: 12 }),
    });
    expect(h.stored()._architectTokens).toBe(12);
  });
});

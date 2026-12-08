/**
 * The architect's empty brief end to end, through the real executor and a
 * fake gateway (0.21.0 Dev Plan task 32; #232; Decisions 224, 234, 236,
 * 265(a), 266(c)).
 *
 * @module orchestrator/emptyBrief.gateway.test
 */

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import type { ServiceConfig } from '../schema/config.js';
import {
  makePhaseHarness,
  PHASE_CONFIG,
  type PhaseHarness,
  spawnedPhases,
} from '../test/phaseHarness.js';

let h: PhaseHarness;

/**
 * One sequence against a gateway that writes `output`, or each of
 * `output` in turn.
 */
const run = (output: string | string[], config: ServiceConfig = PHASE_CONFIG) =>
  h.run(
    {
      ...(typeof output === 'string' ? { output } : { outputs: output }),
      session: () => ({ status: 'done', totalTokens: 42 }),
    },
    { config },
  );

beforeEach(() => {
  h = makePhaseHarness();
});

afterEach(() => {
  h.cleanup();
});

describe('an empty architect brief', () => {
  it('fails EMPTY_BRIEF, records _emptyBrief and the attempt, stores no brief', async () => {
    const { result } = await run(' \n\t ');

    expect(result.phases[0]?.result.error?.code).toBe('EMPTY_BRIEF');
    const meta = h.stored();
    expect(meta._builder).toBeUndefined();
    expect(meta._phaseState?.architect).toBe('failed');
    expect(meta._emptyBrief).toEqual({
      attempts: 1,
      outputChars: 4,
      tokens: 42,
    });
    expect(meta._error).toMatchObject({
      step: 'architect',
      code: 'EMPTY_BRIEF',
    });
    expect(meta._error?.message).toContain('4 characters, 42 tokens');
    expect(meta._error?.message).toContain('1 of 3');
    expect(meta._inputs?.architect?.attemptedAt).toBeDefined();
    expect(meta._structureHash).toEqual(expect.any(String));
  });

  it('is retried on the next run and rejected when attempts reach the limit', async () => {
    const config = { ...PHASE_CONFIG, emptyBriefRetries: 2 };
    await run('', config);
    expect(h.stored()._error?.code).toBe('EMPTY_BRIEF');

    const second = await run('ANNOUNCE_SKIP', config);
    expect(spawnedPhases(second.gateway)).toEqual(['ARCHITECT']);
    expect(h.stored()._error?.code).toBe('EMPTY_BRIEF_REJECTED');
    expect(h.stored()._emptyBrief?.attempts).toBe(2);
    expect(h.stored()._error?.message).toContain('rejected');

    // Rejected: owes nothing, so nothing is spawned; the builder never ran.
    const third = await run('A brief', config);
    expect(third.result.outcome).toBe('owesNothing');
    expect(spawnedPhases(third.gateway)).toEqual([]);
  });

  it('reads emptyBriefRetries when the brief is recorded (Decision 265(a))', async () => {
    await run('', { ...PHASE_CONFIG, emptyBriefRetries: 5 });
    expect(h.stored()._error?.code).toBe('EMPTY_BRIEF');

    await run('', { ...PHASE_CONFIG, emptyBriefRetries: 2 });
    expect(h.stored()._error?.code).toBe('EMPTY_BRIEF_REJECTED');
  });

  it('a non-empty brief clears _emptyBrief and the error', async () => {
    await run('');
    expect(h.stored()._emptyBrief).toBeDefined();

    const { gateway, result } = await run([
      'A real brief',
      '{"_content":"built"}',
      'feedback',
    ]);
    // The sequence goes on to build from the brief.
    expect(spawnedPhases(gateway)).toEqual(['ARCHITECT', 'BUILDER', 'CRITIC']);
    // The returned meta drops the keys too, not only the file.
    const updated = result.phases[0]?.result.updatedMeta ?? {};
    expect('_emptyBrief' in updated || '_error' in updated).toBe(false);
    const meta = h.stored();
    expect(meta._builder).toBe('A real brief');
    expect(meta._emptyBrief).toBeUndefined();
    expect(meta._error).toBeUndefined();
    expect(meta._phaseState?.architect).toBe('fresh');
  });

  it('never runs the builder on an empty brief over an older one', async () => {
    h.write({
      _builder: 'The old brief',
      _content: 'Old content',
      _phaseState: { architect: 'pending', builder: 'stale', critic: 'stale' },
    });
    await run('   ');
    expect(h.stored()._builder).toBe('The old brief');

    // The failed architect is retried, not the builder.
    const { gateway } = await run('   ');
    expect(spawnedPhases(gateway)).toEqual(['ARCHITECT']);
    expect(h.stored()._emptyBrief?.attempts).toBe(2);
  });
});

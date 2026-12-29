/**
 * The architect's empty brief end to end, through the real executor and a
 * fake gateway (#232; Decisions 224, 234, 236).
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
  it(
    'is retried on the next run and rejected when attempts reach the limit',
    {
      meta: {
        harm: 'money',
        catches:
          'An architect that keeps answering nothing is asked again on every tick, without end.',
      },
    },
    async () => {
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
    },
  );

  it(
    'never runs the builder on an empty brief over an older one',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'An empty answer from the architect replaces the working brief.',
      },
    },
    async () => {
      h.write({
        _builder: 'The old brief',
        _content: 'Old content',
        _phaseState: {
          architect: 'pending',
          builder: 'stale',
          critic: 'stale',
        },
      });
      await run('   ');
      expect(h.stored()._builder).toBe('The old brief');

      // The failed architect is retried, not the builder.
      const { gateway } = await run('   ');
      expect(spawnedPhases(gateway)).toEqual(['ARCHITECT']);
      expect(h.stored()._emptyBrief?.attempts).toBe(2);
    },
  );
});

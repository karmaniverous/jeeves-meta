/**
 * The builder's decline end to end, through the real executor and a fake
 * gateway (Decisions 235, 239, 247, 255).
 *
 * @module orchestrator/decline.gateway.test
 */

import { existsSync } from 'node:fs';

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import { hashText } from '../inputs/index.js';
import type { MetaJson } from '../schema/index.js';
import { makePhaseHarness, type PhaseHarness } from '../test/phaseHarness.js';

let h: PhaseHarness;

const LAST_BUILD = '2026-12-01T00:00:00.000Z';

/** A built meta owing its builder, whose last build ran with `brief`. */
const owingBuilder = (
  brief: string,
  overrides: Partial<MetaJson> = {},
): MetaJson => ({
  _builder: 'the brief',
  _content: 'kept content',
  status: 'kept field',
  _synthesisCount: 2,
  _generatedAt: LAST_BUILD,
  _inputs: {
    builder: {
      startedAt: LAST_BUILD,
      brief: hashText(brief),
      childContent: {},
      crossRefContent: {},
    },
  },
  _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
  ...overrides,
});

/** The builder task the gateway was asked to run. */
const builderTask = (
  gateway: Awaited<ReturnType<PhaseHarness['run']>>['gateway'],
) =>
  gateway.calls.find((c) => c.tool === 'sessions_spawn')?.args.task as string;

const decline = JSON.stringify({ _unchanged: true, reason: 'nothing new' });

beforeEach(() => {
  h = makePhaseHarness();
});

afterEach(() => {
  h.cleanup();
});

describe('an allowed decline', () => {
  it(
    'keeps _content, records the build, sets builder and critic fresh',
    {
      meta: {
        harm: 'data-loss',
        catches: 'A builder that reports no change wipes the existing content.',
      },
    },
    async () => {
      h.write(owingBuilder('the brief'));
      const { gateway, result } = await h.run({
        output: decline,
        session: () => ({ status: 'done', totalTokens: 30 }),
      });

      expect(builderTask(gateway)).toContain('## DECLINING');
      expect(result.phases[0]?.result).toMatchObject({
        declined: { reason: 'nothing new' },
        cycleComplete: true,
      });
      const meta = h.stored();
      expect(meta._content).toBe('kept content');
      expect(meta.status).toBe('kept field');
      expect(meta._phaseState).toEqual({
        architect: 'fresh',
        builder: 'fresh',
        critic: 'fresh',
      });
      expect(meta._synthesisCount).toBe(3);
      expect(meta._generatedAt).not.toBe(LAST_BUILD);
      expect(meta._builderTokens).toBe(30);
      expect(meta._inputs?.builder?.brief).toBe(hashText('the brief'));
      expect(meta._inputs?.builder?.startedAt).not.toBe(LAST_BUILD);
      // Nothing is archived.
      expect(existsSync(`${h.owner}/.meta/archive`)).toBe(false);
    },
  );
});

describe('a decline that is not allowed', () => {
  it.each<[string, MetaJson]>([
    ['the brief changed since the last build', owingBuilder('an older brief')],
    [
      'there is no _content',
      owingBuilder('the brief', { _content: undefined }),
    ],
  ])(
    'fails INVALID_DECLINE when %s',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A builder that declines when it may not counts as done, so a changed brief is never built.',
      },
    },
    async (_name, meta) => {
      h.write(meta);
      const { gateway } = await h.run({ output: decline });
      expect(builderTask(gateway)).not.toContain('## DECLINING');
      const stored = h.stored();
      expect(stored._error).toMatchObject({
        step: 'builder',
        code: 'INVALID_DECLINE',
      });
      expect(stored._error?.message).toContain('nothing new');
      expect(stored._phaseState?.builder).toBe('failed');
      expect(stored._content).toBe(meta._content);
      expect(stored._synthesisCount).toBe(2);
    },
  );
});

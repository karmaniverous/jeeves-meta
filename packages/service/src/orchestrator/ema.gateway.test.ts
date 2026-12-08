/**
 * Token averages and the declined progress report, through the real
 * executor and a fake gateway (0.21.0 Dev Plan task 36; #172; Decisions
 * 241, 251(d,f), 292(c)).
 *
 * @module orchestrator/ema.gateway.test
 */

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import { hashText } from '../inputs/index.js';
import type { ProgressEvent } from '../progress/index.js';
import type { MetaJson } from '../schema/index.js';
import { makePhaseHarness, type PhaseHarness } from '../test/phaseHarness.js';

let h: PhaseHarness;

const done = (totalTokens?: number) => () => ({ status: 'done', totalTokens });

/** A built meta owing its builder, whose brief the last build ran with. */
const owingBuilder = (overrides: Partial<MetaJson> = {}): MetaJson => ({
  _builder: 'brief',
  _content: 'content',
  _inputs: {
    builder: {
      startedAt: '2026-12-01T00:00:00.000Z',
      brief: hashText('brief'),
      childContent: {},
      crossRefContent: {},
    },
  },
  _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
  ...overrides,
});

beforeEach(() => {
  h = makePhaseHarness();
});

afterEach(() => {
  h.cleanup();
});

describe('token averages (#172)', () => {
  it('start at the first known count', async () => {
    await h.run({ output: 'brief', session: done(100) });
    expect(h.stored()._architectTokensAvg).toBe(100);
  });

  it('move by the EMA after each successful phase', async () => {
    h.write({ _architectTokensAvg: 200 });
    await h.run({ output: 'brief', session: done(100) });
    expect(h.stored()._architectTokensAvg).toBeCloseTo(0.3 * 100 + 0.7 * 200);
  });

  it('cover the builder and the critic', async () => {
    h.write(owingBuilder({ _builderTokensAvg: 10 }));
    // One sequence: the builder, then the critic.
    await h.run({
      outputs: ['{"_content":"new"}', 'feedback'],
      session: done(20),
    });
    expect(h.stored()._builderTokensAvg).toBeCloseTo(13);
    expect(h.stored()._criticTokensAvg).toBe(20);
  });

  it('include a declined build', async () => {
    h.write(owingBuilder({ _builderTokensAvg: 10 }));
    await h.run({ output: 'ANNOUNCE_SKIP', session: done(20) });
    expect(h.stored()._builderTokensAvg).toBeCloseTo(13);
  });

  it('skip a phase with no token count', async () => {
    h.write({ _architectTokensAvg: 200 });
    await h.run({ output: 'brief', session: done() });
    expect(h.stored()._architectTokensAvg).toBe(200);
  });

  it('skip a failed phase', async () => {
    h.write({ _architectTokensAvg: 200 });
    await h.run({ output: '  ', session: done(100) });
    expect(h.stored()._error?.code).toBe('EMPTY_BRIEF');
    expect(h.stored()._architectTokensAvg).toBe(200);
  });
});

describe('the phase_complete report (Decision 241)', () => {
  const completeOf = async (output: string) => {
    const events: ProgressEvent[] = [];
    await h.run(
      { output, session: done(20) },
      { onProgress: (e) => events.push(e) },
    );
    return events.find((e) => e.type === 'phase_complete');
  };

  it('says a build was declined, with the reason', async () => {
    h.write(owingBuilder());
    const event = await completeOf('{"_unchanged": true, "reason": "same"}');
    expect(event).toMatchObject({
      phase: 'builder',
      tokens: 20,
      declined: true,
      reason: 'same',
    });
  });

  it('says nothing of a decline for a build', async () => {
    h.write(owingBuilder());
    const event = await completeOf('{"_content":"new"}');
    expect(event).toBeDefined();
    expect(event).not.toHaveProperty('declined');
  });
});

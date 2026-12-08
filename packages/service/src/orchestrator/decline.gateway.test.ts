/**
 * The builder's decline end to end, through the real executor and a fake
 * gateway (0.21.0 Dev Plan task 35; Decisions 235, 239, 247, 255, 266(c);
 * 273(a) as amended by 282(a)).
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
import {
  makePhaseHarness,
  type PhaseHarness,
  spawnedPhases,
} from '../test/phaseHarness.js';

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
  it('keeps _content, records the build, sets builder and critic fresh', async () => {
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
  });

  it('reads an output of exactly ANNOUNCE_SKIP as a decline', async () => {
    h.write(owingBuilder('the brief'));
    const { result } = await h.run({ output: 'ANNOUNCE_SKIP' });
    expect(result.phases[0]?.result.declined).toEqual({
      reason: 'ANNOUNCE_SKIP',
    });
    expect(h.stored()._phaseState?.critic).toBe('fresh');
  });
});

describe('an output with both a decline and a build', () => {
  it('is a build: the build wins wherever the decline appears', async () => {
    h.write(owingBuilder('the brief'));
    const output =
      'I considered:\n```json\n{"_unchanged": true, "reason": "maybe"}\n```\n' +
      'but chose:\n```json\n{"_content": "rebuilt"}\n```';
    const { gateway, result } = await h.run({
      outputs: [output, 'feedback'],
    });
    expect(result.phases[0]?.result.declined).toBeUndefined();
    expect(h.stored()._content).toBe('rebuilt');
    // A build leaves the critic owed, so the sequence runs it.
    expect(spawnedPhases(gateway)).toEqual(['BUILDER', 'CRITIC']);
  });
});

describe('a decline that is not allowed', () => {
  it.each<[string, MetaJson]>([
    ['the brief changed since the last build', owingBuilder('an older brief')],
    [
      'there is no _content',
      owingBuilder('the brief', { _content: undefined }),
    ],
  ])('fails INVALID_DECLINE when %s', async (_name, meta) => {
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
  });

  it('is not offered again on the run after an INVALID_DECLINE', async () => {
    h.write(
      owingBuilder('the brief', {
        _error: { step: 'builder', code: 'INVALID_DECLINE', message: 'x' },
        _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
      }),
    );
    const { gateway } = await h.run({ output: '{"_content":"rebuilt"}' });
    expect(builderTask(gateway)).not.toContain('## DECLINING');
    expect(h.stored()._content).toBe('rebuilt');
    expect(h.stored()._error).toBeUndefined();
  });
});

/**
 * Tests for aborting a sequence (0.21.0 Dev Plan task 40; Decisions 243,
 * 256, 273(e), 291(h)): an abort between phases stops the sequence and
 * fails nothing; an abort during a phase records it failed with `ABORT`,
 * an architect attempt with its `_inputs`; the runner tells
 * `queue.current` the phase owed next.
 *
 * @module orchestrator/runSequence.abort.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SpawnAbortedError } from '../executor/SpawnAbortedError.js';
import type { MetaJson } from '../schema/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

let f: SequenceFixture;
let controller: AbortController;

const owingBuilder: MetaJson = {
  _builder: 'brief',
  _content: 'content',
  _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
};

beforeEach(() => {
  f = makeSequenceFixture();
  controller = new AbortController();
});

afterEach(() => {
  f.cleanup();
});

describe('an abort', () => {
  it('between phases stops the sequence and marks nothing failed', async () => {
    f.write(owingBuilder);
    f.spawn.mockImplementationOnce(() => {
      // The operator aborts as the builder finishes.
      controller.abort();
      return Promise.resolve({ output: '{"_content":"built"}' });
    });
    const result = await f.run('scheduled', { signal: controller.signal });
    expect(f.spawned()).toEqual(['BUILDER']);
    expect(result.error).toBeUndefined();
    const meta = f.stored();
    expect(meta._error).toBeUndefined();
    expect(meta._phaseState).toEqual({
      architect: 'fresh',
      builder: 'fresh',
      critic: 'pending',
    });
    expect(f.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Sequence aborted before its next phase',
    );
  });

  it('during the checks is seen: queue.current is set at the start (256)', async () => {
    f.write({
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'x' },
    });
    const onSequenceStart = vi.fn(() => {
      controller.abort();
    });
    const result = await f.run('manual', {
      signal: controller.signal,
      onSequenceStart,
    });
    // A manual trigger lifts the rejection, so the architect comes first.
    expect(onSequenceStart).toHaveBeenCalledWith('architect');
    expect(result.outcome).toBe('aborted');
    expect(f.spawn).not.toHaveBeenCalled();
  });

  it('before the first phase runs nothing', async () => {
    f.write(owingBuilder);
    controller.abort();
    const result = await f.run('scheduled', { signal: controller.signal });
    expect(result.outcome).toBe('aborted');
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.stored()._error).toBeUndefined();
  });

  it('during a phase records it failed with ABORT, and passes the signal to the spawn', async () => {
    f.write(owingBuilder);
    f.spawn.mockRejectedValueOnce(new SpawnAbortedError());
    const result = await f.run('scheduled', { signal: controller.signal });
    expect(f.spawn.mock.calls[0][1]?.signal).toBe(controller.signal);
    expect(result.error).toEqual({
      step: 'builder',
      code: 'ABORT',
      message: 'Aborted by operator',
    });
    expect(f.stored()._error?.code).toBe('ABORT');
    expect(f.stored()._phaseState?.builder).toBe('failed');
  });

  it('during the architect records the attempt’s inputs too (291(h))', async () => {
    f.spawn.mockRejectedValueOnce(new SpawnAbortedError());
    await f.run();
    expect(f.stored()._error?.code).toBe('ABORT');
    expect(f.stored()._inputs?.architect?.attemptedAt).toBeDefined();
  });

  it('seen by an executor flag records ABORT whatever the error', async () => {
    f.write(owingBuilder);
    f.spawn.mockRejectedValueOnce(new Error('socket closed'));
    const executor = { spawn: f.spawn, aborted: true };
    await f.run('scheduled', { executor });
    expect(f.stored()._error?.code).toBe('ABORT');
  });
});

describe('queue.current between phases (Decision 256)', () => {
  it('is told the phase owed next', async () => {
    f.write(owingBuilder);
    f.answer('{"_content":"built"}', 'feedback');
    const onNextPhase = vi.fn();
    await f.run('scheduled', { onNextPhase });
    // After the critic the cycle is complete: nothing is owed next.
    expect(onNextPhase.mock.calls).toEqual([['critic']]);
  });
});

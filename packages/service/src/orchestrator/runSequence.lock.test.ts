/**
 * Tests for the sequence runner and another holder's `.lock` after its
 * checks (0.21.0 Dev Plan task 39; Decisions 263, 275(b,d)): a lock taken
 * between phases ends the sequence at `info`, and one taken before the
 * baselines write skips that write.
 *
 * @module orchestrator/runSequence.lock.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as RunnerLock from '../runnerLock.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

/** `acquireRunnerLock` fails from this call on (1-based). */
const held = vi.hoisted(() => ({
  from: Infinity,
  calls: 0,
  onTake: undefined as (() => void) | undefined,
}));

vi.mock('../runnerLock.js', async (importOriginal) => {
  const actual = await importOriginal<typeof RunnerLock>();
  return {
    ...actual,
    acquireRunnerLock: (metaPath: string) => {
      held.onTake?.();
      return ++held.calls < held.from
        ? actual.acquireRunnerLock(metaPath)
        : Promise.resolve('otherProcess' as const);
    },
  };
});

let f: SequenceFixture;

beforeEach(() => {
  f = makeSequenceFixture();
  held.calls = 0;
  held.from = Infinity;
  held.onTake = undefined;
});

afterEach(() => {
  f.cleanup();
});

describe('another holder’s lock during a sequence', () => {
  it('ends the sequence before the next phase, at info', async () => {
    f.write({
      _builder: 'brief',
      _content: 'content',
      _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
    });
    f.answer('{"_content":"built"}', 'feedback');
    // The builder takes the lock; the critic finds it held.
    held.from = 2;
    const result = await f.run();
    expect(f.spawned()).toEqual(['BUILDER']);
    expect(result.outcome).toBe('ran');
    expect(f.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Meta is locked by another process; sequence ended',
    );
  });

  it('skips the baselines write', async () => {
    f.write({
      _builder: 'brief',
      _content: 'content',
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    f.answer('feedback');
    // The critic takes the lock; the baselines write finds it held.
    held.from = 2;
    await f.run();
    expect(f.stored()._feedback).toBe('feedback');
    expect(f.stored()._inputs).toBeUndefined();
    expect(f.logger.info).toHaveBeenCalledWith(
      { path: f.metaPath, lock: 'otherProcess' },
      'Meta is locked; missing baselines not written',
    );
  });

  it('runs nothing when the abort lands as the lock is taken', async () => {
    f.write({
      _builder: 'brief',
      _content: 'content',
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    const controller = new AbortController();
    held.onTake = () => {
      controller.abort();
    };
    const result = await f.run('scheduled', { signal: controller.signal });
    expect(result.outcome).toBe('aborted');
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Sequence aborted as its lock was taken',
    );
  });
});

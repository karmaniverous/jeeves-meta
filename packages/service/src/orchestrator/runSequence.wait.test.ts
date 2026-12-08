/**
 * Tests for the runner waiting on a `.lock` this service holds (0.21.0
 * Dev Plan task 39; Decision 300): what a holder wrote meanwhile is read
 * under the lock, not written over; an abort ends the wait; the manual
 * lift and the settle wait too.
 *
 * @module orchestrator/runSequence.wait.test
 */

import { rmSync, writeFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetaJson } from '../schema/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

let f: SequenceFixture;

/** This process holds the lock; `then` runs, and the lock goes, at 150 ms. */
function holdInProcess(then: () => void = () => undefined): void {
  writeFileSync(
    `${f.metaPath}/.lock`,
    JSON.stringify({
      _lockPid: process.pid,
      _lockStartedAt: new Date().toISOString(),
    }),
  );
  setTimeout(() => {
    then();
    rmSync(`${f.metaPath}/.lock`);
  }, 150);
}

const owingCritic: MetaJson = {
  _builder: 'brief',
  _content: 'content',
  _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
};

beforeEach(() => {
  f = makeSequenceFixture();
});

afterEach(() => {
  f.cleanup();
});

describe('waiting for a lock this service holds', () => {
  it('runs what the meta owes once the holder is done, not what it owed before', async () => {
    f.write(owingCritic);
    // The holder (change detection) invalidates the builder meanwhile.
    holdInProcess(() => {
      f.write({
        ...owingCritic,
        _phaseState: {
          architect: 'fresh',
          builder: 'pending',
          critic: 'stale',
        },
      });
    });
    f.answer('{"_content":"rebuilt"}', 'feedback');
    await f.run();
    expect(f.spawned()).toEqual(['BUILDER', 'CRITIC']);
    expect(f.stored()._content).toBe('rebuilt');
  });

  it('ends at an abort during the wait, running nothing', async () => {
    f.write(owingCritic);
    holdInProcess();
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, 50);
    const result = await f.run('scheduled', { signal: controller.signal });
    expect(result.outcome).toBe('aborted');
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.stored()._error).toBeUndefined();
  });

  it('lifts a rejected meta once the holder is done', async () => {
    f.write({
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'x' },
    });
    holdInProcess();
    f.answer('');
    const result = await f.run('manual');
    expect(f.spawned()).toEqual(['ARCHITECT']);
    expect(result.error?.code).toBe('EMPTY_BRIEF');
  });

  it('settles an empty scope once the holder is done', async () => {
    f.scope.length = 0;
    f.write(owingCritic);
    holdInProcess();
    expect((await f.run()).outcome).toBe('settled');
    expect(f.stored()._phaseState?.critic).toBe('fresh');
  });
});

/**
 * Tests for the sequence runner and another holder's `.lock` between
 * phases (0.21.0 Dev Plan task 39; Decisions 263, 275(d)): a lock taken by
 * another holder after the first phase ends the sequence at `info`.
 *
 * @module orchestrator/runSequence.lock.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Lock from '../lock.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

const elsewhere = vi.hoisted(() => ({ from: Infinity, calls: 0 }));

vi.mock('../lock.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Lock>();
  return {
    ...actual,
    isLockedElsewhere: (metaPath: string) =>
      ++elsewhere.calls >= elsewhere.from || actual.isLockedElsewhere(metaPath),
  };
});

let f: SequenceFixture;

beforeEach(() => {
  f = makeSequenceFixture();
  elsewhere.calls = 0;
  elsewhere.from = Infinity;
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
    // Checks 6 and the first phase see no lock; the critic's does.
    elsewhere.from = 3;
    const result = await f.run();
    expect(f.spawned()).toEqual(['BUILDER']);
    expect(result.outcome).toBe('ran');
    expect(f.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Meta is locked by another holder; sequence ended',
    );
  });
});

/**
 * Tests for the runner's last step, writing missing baselines (0.21.0 Dev
 * Plan task 39; Decisions 260, 269, 275(b)): a failure there is logged,
 * since the sequence's phases are already saved.
 *
 * @module orchestrator/runSequence.baselines.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Inputs from '../inputs/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

vi.mock('../inputs/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Inputs>()),
  missingBaselines: () => {
    throw new Error('unreadable child');
  },
}));

let f: SequenceFixture;

beforeEach(() => {
  f = makeSequenceFixture();
});

afterEach(() => {
  f.cleanup();
});

describe('writing missing baselines', () => {
  it('logs a failure at warn and keeps the sequence’s result', async () => {
    f.write({
      _builder: 'brief',
      _content: 'content',
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    f.answer('feedback');
    const result = await f.run();
    expect(result).toMatchObject({ outcome: 'ran', cycleComplete: true });
    expect(f.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Could not write missing baselines after a sequence',
    );
    expect(f.stored()._feedback).toBe('feedback');
  });
});

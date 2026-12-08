/**
 * Tests for the runner's last step, writing missing baselines (0.21.0 Dev
 * Plan task 39; Decisions 260, 269, 275(b)): a failure there is logged,
 * since the sequence's phases are already saved.
 *
 * @module orchestrator/runSequence.baselines.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Read from '../readMetaJson.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

/** Once set, reading meta.json fails. */
const reads = vi.hoisted(() => ({ fail: false }));

vi.mock('../readMetaJson.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Read>();
  return {
    readMetaJson: (metaPath: string) =>
      reads.fail
        ? Promise.reject(new Error('unreadable'))
        : actual.readMetaJson(metaPath),
  };
});

let f: SequenceFixture;

beforeEach(() => {
  f = makeSequenceFixture();
  reads.fail = false;
});

afterEach(() => {
  f.cleanup();
});

describe('writing missing baselines', () => {
  it('logs a failure at warn and keeps the sequence’s result', async () => {
    // Built before 0.21: it lacks baselines.
    f.write({
      _builder: 'brief',
      _content: 'content',
      _generatedAt: '2026-01-01T00:00:00.000Z',
      _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
    });
    f.spawn.mockImplementationOnce(() => {
      reads.fail = true;
      return Promise.resolve({ output: 'not json' });
    });
    const result = await f.run();
    expect(result).toMatchObject({ outcome: 'ran' });
    expect(result.error?.step).toBe('builder');
    expect(f.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Could not write missing baselines after a sequence',
    );
    reads.fail = false;
    expect(f.stored()._phaseState?.builder).toBe('failed');
    expect(f.stored()._inputs).toBeUndefined();
  });
});

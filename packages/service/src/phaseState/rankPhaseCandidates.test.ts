/**
 * Tests for `rankPhaseCandidates`: the full ranked list.
 *
 * @module phaseState/rankPhaseCandidates.test
 */

import { describe, expect, it } from 'vitest';

import { candidate } from './phaseScheduler.fixtures.js';
import { rankPhaseCandidates } from './phaseScheduler.js';

describe('rankPhaseCandidates', () => {
  it('returns full sorted list, not just the first', () => {
    const metas = [
      candidate('arch/.meta', {
        architect: 'pending',
        builder: 'stale',
        critic: 'stale',
      }),
      candidate('build/.meta', {
        architect: 'fresh',
        builder: 'pending',
        critic: 'stale',
      }),
      candidate('crit/.meta', {
        architect: 'fresh',
        builder: 'fresh',
        critic: 'pending',
      }),
    ];

    const ranked = rankPhaseCandidates(metas, 1);
    expect(ranked).toHaveLength(3);
    expect(ranked[0].owedPhase).toBe('critic');
    expect(ranked[0].band).toBe(1);
    expect(ranked[1].owedPhase).toBe('builder');
    expect(ranked[1].band).toBe(2);
    expect(ranked[2].owedPhase).toBe('architect');
    expect(ranked[2].band).toBe(3);
  });

  it('sorts within band by effective staleness descending', () => {
    const metas = [
      candidate(
        'a/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 100 },
      ),
      candidate(
        'b/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 5000 },
      ),
      candidate(
        'c/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 2000 },
      ),
    ];

    const ranked = rankPhaseCandidates(metas, 0);
    expect(ranked[0].node.metaPath).toBe('b/.meta');
    expect(ranked[1].node.metaPath).toBe('c/.meta');
    expect(ranked[2].node.metaPath).toBe('a/.meta');
  });

  it('returns empty array when all candidates are ineligible', () => {
    const metas = [
      candidate('a/.meta', {
        architect: 'fresh',
        builder: 'fresh',
        critic: 'fresh',
      }),
    ];
    const ranked = rankPhaseCandidates(metas, 1);
    expect(ranked).toEqual([]);
  });

  it('ranks a meta whose last sequence failed after every other (283)', () => {
    const error = { step: 'critic' as const, code: 'X', message: 'm' };
    const metas = [
      candidate(
        'failed-critic/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 9000, meta: { _error: error } },
      ),
      candidate(
        'arch/.meta',
        { architect: 'pending', builder: 'stale', critic: 'stale' },
        { actualStaleness: 10 },
      ),
      candidate(
        'crit/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 10 },
      ),
    ];
    const ranked = rankPhaseCandidates(metas, 0);
    expect(ranked.map((c) => [c.node.metaPath, c.failed])).toEqual([
      ['crit/.meta', false],
      ['arch/.meta', false],
      ['failed-critic/.meta', true],
    ]);
  });

  it('breaks a staleness tie by meta path, whatever the input order (#264)', () => {
    const pending = {
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    } as const;
    const paths = ['c/.meta', 'a/.meta', 'b/.meta'];
    for (const order of [paths, [...paths].reverse()]) {
      const ranked = rankPhaseCandidates(
        order.map((p) => candidate(p, pending, { actualStaleness: 100 })),
        0,
      );
      expect(ranked.map((c) => c.node.metaPath)).toEqual([
        'a/.meta',
        'b/.meta',
        'c/.meta',
      ]);
    }
  });
});

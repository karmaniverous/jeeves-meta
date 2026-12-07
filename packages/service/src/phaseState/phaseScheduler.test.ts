/**
 * Tests for `selectPhaseCandidate`: eligibility, priority bands and the
 * staleness tiebreak.
 *
 * @module phaseState/phaseScheduler.test
 */

import { describe, expect, it } from 'vitest';

import { candidate } from './phaseScheduler.fixtures.js';
import { selectPhaseCandidate } from './phaseScheduler.js';

describe('selectPhaseCandidate', () => {
  it('returns null for empty input', () => {
    expect(selectPhaseCandidate([], 1)).toBeNull();
  });

  it('returns null when all metas are fully fresh', () => {
    const result = selectPhaseCandidate(
      [
        candidate('a/.meta', {
          architect: 'fresh',
          builder: 'fresh',
          critic: 'fresh',
        }),
      ],
      1,
    );
    expect(result).toBeNull();
  });

  it('returns null when all candidates are locked', () => {
    const result = selectPhaseCandidate(
      [
        candidate(
          'a/.meta',
          { architect: 'pending', builder: 'stale', critic: 'stale' },
          { locked: true },
        ),
      ],
      1,
    );
    expect(result).toBeNull();
  });

  it('excludes disabled metas unless override', () => {
    const result = selectPhaseCandidate(
      [
        candidate(
          'a/.meta',
          { architect: 'pending', builder: 'stale', critic: 'stale' },
          { disabled: true },
        ),
      ],
      1,
    );
    expect(result).toBeNull();

    const withOverride = selectPhaseCandidate(
      [
        candidate(
          'a/.meta',
          { architect: 'pending', builder: 'stale', critic: 'stale' },
          { disabled: true, isOverride: true },
        ),
      ],
      1,
    );
    expect(withOverride).not.toBeNull();
    expect(withOverride!.owedPhase).toBe('architect');
  });

  it('skips phases in stale state (not yet pending)', () => {
    // Builder is stale (not pending) — architect is fresh, so builder is first
    // non-fresh, but stale is not scheduler-eligible
    const result = selectPhaseCandidate(
      [
        candidate('a/.meta', {
          architect: 'fresh',
          builder: 'stale',
          critic: 'stale',
        }),
      ],
      1,
    );
    expect(result).toBeNull();
  });

  it('picks pending critic over pending builder over pending architect', () => {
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

    const result = selectPhaseCandidate(metas, 1);
    expect(result).not.toBeNull();
    expect(result!.node.metaPath).toBe('crit/.meta');
    expect(result!.owedPhase).toBe('critic');
    expect(result!.band).toBe(1);
  });

  it('picks builder over architect when no critic is pending', () => {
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
    ];

    const result = selectPhaseCandidate(metas, 1);
    expect(result!.node.metaPath).toBe('build/.meta');
    expect(result!.owedPhase).toBe('builder');
    expect(result!.band).toBe(2);
  });

  it('breaks ties within band by effective staleness (higher wins)', () => {
    const metas = [
      candidate(
        'a/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 1000 },
      ),
      candidate(
        'b/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 5000 },
      ),
    ];

    const result = selectPhaseCandidate(metas, 1);
    expect(result!.node.metaPath).toBe('b/.meta');
  });

  it('failed phase is not scheduler-eligible', () => {
    const result = selectPhaseCandidate(
      [
        candidate('a/.meta', {
          architect: 'fresh',
          builder: 'failed',
          critic: 'stale',
        }),
      ],
      1,
    );
    expect(result).toBeNull();
  });

  it('running phase is not scheduler-eligible', () => {
    const result = selectPhaseCandidate(
      [
        candidate('a/.meta', {
          architect: 'fresh',
          builder: 'running',
          critic: 'stale',
        }),
      ],
      1,
    );
    expect(result).toBeNull();
  });

  it('returns correct band and owedPhase', () => {
    const result = selectPhaseCandidate(
      [
        candidate('a/.meta', {
          architect: 'pending',
          builder: 'stale',
          critic: 'stale',
        }),
      ],
      1,
    );
    expect(result!.owedPhase).toBe('architect');
    expect(result!.band).toBe(3);
  });

  it('treeDepth with depthWeight influences tiebreak', () => {
    const metas = [
      candidate(
        'shallow/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 1000, treeDepth: 0 },
      ),
      candidate(
        'deep/.meta',
        { architect: 'fresh', builder: 'fresh', critic: 'pending' },
        { actualStaleness: 1000, treeDepth: 5 },
      ),
    ];

    // With depthWeight = 0, same staleness → order depends on effective staleness calc
    const noWeight = selectPhaseCandidate(metas, 0);
    expect(noWeight).not.toBeNull();

    // With depthWeight > 0, deeper node should get boosted staleness
    const withWeight = selectPhaseCandidate(metas, 2);
    expect(withWeight).not.toBeNull();
    expect(withWeight!.node.metaPath).toBe('deep/.meta');
  });
});

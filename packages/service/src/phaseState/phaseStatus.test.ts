/**
 * Tests for `phaseStatus`: the stored phase state beside the rule's owed
 * phase (Decisions 253, 258, 284(b)).
 *
 * @module phaseState/phaseStatus.test
 */

import { describe, expect, it } from 'vitest';

import { phaseStatus } from './phaseStatus.js';

const config = { architectEvery: 10 };

describe('phaseStatus', () => {
  it('shows a failed builder as stored, owing the rule’s phase', () => {
    const meta = {
      _builder: 'brief',
      _error: { step: 'builder' as const, code: 'X', message: 'timeout' },
    };
    expect(phaseStatus(meta, config)).toEqual({
      phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
      owedPhase: 'builder',
    });
  });

  it('owes the architect when there is no brief (Decision 284(b))', () => {
    const meta = {
      _error: { step: 'builder' as const, code: 'X', message: 'timeout' },
    };
    expect(phaseStatus(meta, config)).toEqual({
      phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
      owedPhase: 'architect',
    });
  });

  it('shows a rejected meta as failed, owing nothing', () => {
    const meta = {
      _phaseState: {
        architect: 'failed' as const,
        builder: 'stale' as const,
        critic: 'stale' as const,
      },
      _error: {
        step: 'architect' as const,
        code: 'EMPTY_BRIEF_REJECTED',
        message: 'empty',
      },
    };
    expect(phaseStatus(meta, config)).toEqual({
      phaseState: meta._phaseState,
      owedPhase: null,
    });
  });

  it('applies architectEvery to a fully fresh meta', () => {
    const fresh = {
      architect: 'fresh' as const,
      builder: 'fresh' as const,
      critic: 'fresh' as const,
    };
    const meta = { _builder: 'b', _phaseState: fresh, _synthesisCount: 10 };
    expect(phaseStatus(meta, config)).toEqual({
      phaseState: fresh,
      owedPhase: 'architect',
    });
  });
});

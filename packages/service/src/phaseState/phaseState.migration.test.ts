/**
 * Phase-state machine integration tests: migration verification (Task
 * #14, `derivePhaseState` backward compatibility) and full-cycle
 * completion logic (Task #17).
 *
 * @module phaseState/phaseState.migration.test
 */

import { describe, expect, it } from 'vitest';

import type { MetaJson, PhaseState } from '../schema/meta.js';
import { derivePhaseState } from './derivePhaseState.js';
import {
  architectSuccess,
  builderSuccess,
  criticSuccess,
  enforceInvariant,
  freshPhaseState,
  getOwedPhase,
  initialPhaseState,
  invalidateArchitect,
  isFullyFresh,
  phaseFailed,
  phaseRunning,
  retryPhase,
} from './phaseTransitions.js';

// ── Task #14: Migration verification ────────────────────────────────

describe('migration verification (Task #14)', () => {
  it('never-synthesized meta gains valid _phaseState', () => {
    const meta: MetaJson = {};
    const ps = derivePhaseState(meta);
    expect(ps.architect).toBe('pending');
    expect(ps.builder).toBe('stale');
    expect(ps.critic).toBe('stale');
    expect(getOwedPhase(ps)).toBe('architect');
  });

  it('fully-fresh meta (all outputs present) derives to all-fresh', () => {
    const meta: MetaJson = {
      _builder: 'brief',
      _content: 'output',
      _feedback: 'evaluation',
      _generatedAt: new Date().toISOString(),
    };
    const ps = derivePhaseState(meta);
    expect(isFullyFresh(ps)).toBe(true);
  });

  it('_error.step=architect maps to architect failed', () => {
    const meta: MetaJson = {
      _error: { step: 'architect', code: 'ERROR', message: 'fail' },
    };
    const ps = derivePhaseState(meta);
    expect(ps.architect).toBe('failed');
  });

  it('_error.step=builder maps to builder failed', () => {
    const meta: MetaJson = {
      _builder: 'brief',
      _error: { step: 'builder', code: 'TIMEOUT', message: 'timeout' },
    };
    const ps = derivePhaseState(meta);
    expect(ps.builder).toBe('failed');
    expect(ps.architect).toBe('fresh');
  });

  it('_error.step=critic maps to critic failed', () => {
    const meta: MetaJson = {
      _builder: 'brief',
      _content: 'output',
      _error: { step: 'critic', code: 'ERROR', message: 'fail' },
    };
    const ps = derivePhaseState(meta);
    expect(ps.critic).toBe('failed');
    expect(ps.architect).toBe('fresh');
    expect(ps.builder).toBe('fresh');
  });

  it('existing _phaseState is returned unchanged (round-trip)', () => {
    const expected: PhaseState = {
      architect: 'fresh',
      builder: 'failed',
      critic: 'stale',
    };
    const meta: MetaJson = { _phaseState: expected };
    expect(derivePhaseState(meta)).toEqual(expected);
  });

  it('reserved properties survive derivation (steer, crossRefs, etc.)', () => {
    const meta: MetaJson = {
      _steer: 'focus on X',
      _crossRefs: ['/a', '/b'],
      _emphasis: 2.0,
      _depth: 3,
      _builder: 'brief',
      _content: 'content',
      _feedback: 'ok',
      _generatedAt: new Date().toISOString(),
    };
    const ps = derivePhaseState(meta);
    expect(isFullyFresh(ps)).toBe(true);
    // Properties should still be on the meta object
    expect(meta._steer).toBe('focus on X');
    expect(meta._crossRefs).toEqual(['/a', '/b']);
  });

  it('architect invalidation via steerChanged', () => {
    const meta: MetaJson = {
      _builder: 'brief',
      _content: 'content',
      _feedback: 'ok',
      _generatedAt: new Date().toISOString(),
    };
    const ps = derivePhaseState(meta, {
      structureChanged: false,
      steerChanged: true,
      crossRefsChanged: false,
      architectEvery: 10,
    });
    expect(ps.architect).toBe('pending');
    expect(ps.builder).toBe('stale');
    expect(ps.critic).toBe('stale');
  });

  it('architect invalidation via crossRefsChanged', () => {
    const meta: MetaJson = {
      _builder: 'brief',
      _content: 'content',
      _feedback: 'ok',
      _generatedAt: new Date().toISOString(),
    };
    const ps = derivePhaseState(meta, {
      structureChanged: false,
      steerChanged: false,
      crossRefsChanged: true,
      architectEvery: 10,
    });
    expect(ps.architect).toBe('pending');
  });
});

// ── Task #15: Cascade + surgical-retry ──────────────────────────────

describe('full-cycle completion (Task #17)', () => {
  it('cycle completes only when all three phases are fresh', () => {
    // After architect success: not complete
    let ps = architectSuccess(initialPhaseState());
    expect(isFullyFresh(ps)).toBe(false);

    // After builder success: not complete
    ps = phaseRunning(ps, 'builder');
    ps = builderSuccess(ps);
    expect(isFullyFresh(ps)).toBe(false);

    // After critic success: COMPLETE
    ps = phaseRunning(ps, 'critic');
    ps = criticSuccess(ps);
    expect(isFullyFresh(ps)).toBe(true);
  });

  it('critic failure prevents cycle completion', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'running',
    };
    ps = phaseFailed(ps, 'critic');
    expect(isFullyFresh(ps)).toBe(false);
  });

  it('after critic retry success, cycle completes and can be archived', () => {
    // Start with critic failed
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'failed',
    };

    // Retry
    ps = retryPhase(ps, 'critic');
    ps = phaseRunning(ps, 'critic');
    ps = criticSuccess(ps);
    expect(isFullyFresh(ps)).toBe(true);
  });

  it('architect success transitions to builder pending', () => {
    const ps = architectSuccess(initialPhaseState());
    expect(ps).toEqual({
      architect: 'fresh',
      builder: 'pending',
      critic: 'stale',
    });
  });

  it('enforceInvariant promotes stale to pending when it becomes first non-fresh', () => {
    // Simulate: architect completes, builder should become pending
    const ps = enforceInvariant({
      architect: 'fresh',
      builder: 'stale',
      critic: 'stale',
    });
    expect(ps.builder).toBe('pending');
    expect(ps.critic).toBe('stale');
  });

  it('fully fresh after invalidation starts new cycle', () => {
    let ps = freshPhaseState();
    expect(isFullyFresh(ps)).toBe(true);

    // New invalidation restarts the cycle
    ps = invalidateArchitect(ps);
    expect(isFullyFresh(ps)).toBe(false);
    expect(getOwedPhase(ps)).toBe('architect');
  });
});

// ── Tasks #14-17 I/O integration tests ──────────────────────────────

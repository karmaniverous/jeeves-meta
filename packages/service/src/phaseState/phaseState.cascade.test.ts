/**
 * Phase-state machine integration tests: cascade and surgical-retry
 * sequences (Task #15).
 *
 * @module phaseState/phaseState.cascade.test
 */

import { describe, expect, it } from 'vitest';

import type { PhaseState } from '../schema/meta.js';
import {
  architectSuccess,
  builderSuccess,
  criticSuccess,
  getOwedPhase,
  initialPhaseState,
  invalidateArchitect,
  invalidateBuilder,
  isFullyFresh,
  phaseFailed,
  phaseRunning,
  retryPhase,
} from './phaseTransitions.js';

describe('cascade integration (Task #15)', () => {
  it('full forward cascade: architect → builder → critic → fully fresh', () => {
    // Start: initial state (never-synthesized)
    let ps = initialPhaseState();
    expect(getOwedPhase(ps)).toBe('architect');

    // Architect runs and succeeds
    ps = phaseRunning(ps, 'architect');
    ps = architectSuccess(ps);
    expect(ps.architect).toBe('fresh');
    expect(ps.builder).toBe('pending');
    expect(ps.critic).toBe('stale');
    expect(getOwedPhase(ps)).toBe('builder');

    // Builder runs and succeeds
    ps = phaseRunning(ps, 'builder');
    ps = builderSuccess(ps);
    expect(ps.builder).toBe('fresh');
    expect(ps.critic).toBe('pending');
    expect(getOwedPhase(ps)).toBe('critic');

    // Critic runs and succeeds
    ps = phaseRunning(ps, 'critic');
    ps = criticSuccess(ps);
    expect(isFullyFresh(ps)).toBe(true);
    expect(getOwedPhase(ps)).toBeNull();
  });

  it('architect invalidation mid-cycle cascades downstream', () => {
    // Start: builder just completed, critic pending
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'pending',
    };

    // External change invalidates architect
    ps = invalidateArchitect(ps);
    expect(ps.architect).toBe('pending');
    expect(ps.builder).toBe('stale');
    expect(ps.critic).toBe('stale');
    expect(getOwedPhase(ps)).toBe('architect');
  });

  it('builder invalidation when architect is fresh', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'fresh',
    };

    ps = invalidateBuilder(ps);
    expect(ps.architect).toBe('fresh');
    expect(ps.builder).toBe('pending');
    expect(ps.critic).toBe('stale');
    expect(getOwedPhase(ps)).toBe('builder');
  });

  it('builder invalidation when architect is not fresh has no effect', () => {
    let ps: PhaseState = {
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    };

    ps = invalidateBuilder(ps);
    // Architect is still the first non-fresh
    expect(getOwedPhase(ps)).toBe('architect');
  });

  it('critic failure does not cascade — upstream and downstream untouched', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'running',
    };

    ps = phaseFailed(ps, 'critic');
    expect(ps.architect).toBe('fresh');
    expect(ps.builder).toBe('fresh');
    expect(ps.critic).toBe('failed');
  });

  it('builder failure preserves upstream architect fresh', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'running',
      critic: 'stale',
    };

    ps = phaseFailed(ps, 'builder');
    expect(ps.architect).toBe('fresh');
    expect(ps.builder).toBe('failed');
    expect(ps.critic).toBe('stale');
  });

  it('surgical retry: critic failed → pending → running → success', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'failed',
    };

    // Retry: failed → pending
    ps = retryPhase(ps, 'critic');
    expect(ps.critic).toBe('pending');

    // Run
    ps = phaseRunning(ps, 'critic');
    expect(ps.critic).toBe('running');

    // Success
    ps = criticSuccess(ps);
    expect(isFullyFresh(ps)).toBe(true);
  });

  it('surgical retry: builder failed → pending → running → success', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'failed',
      critic: 'stale',
    };

    ps = retryPhase(ps, 'builder');
    expect(ps.builder).toBe('pending');
    expect(ps.critic).toBe('stale');

    ps = phaseRunning(ps, 'builder');
    ps = builderSuccess(ps);
    expect(ps.builder).toBe('fresh');
    expect(ps.critic).toBe('pending');
  });

  it('abort sets phase to failed, upstream/downstream untouched', () => {
    let ps: PhaseState = {
      architect: 'fresh',
      builder: 'running',
      critic: 'stale',
    };

    // Abort = failure
    ps = phaseFailed(ps, 'builder');
    expect(ps.architect).toBe('fresh');
    expect(ps.builder).toBe('failed');
    expect(ps.critic).toBe('stale');

    // Re-eligible on next tick
    ps = retryPhase(ps, 'builder');
    expect(ps.builder).toBe('pending');
  });

  it('retry on non-failed phase is a no-op', () => {
    const ps: PhaseState = {
      architect: 'fresh',
      builder: 'pending',
      critic: 'stale',
    };
    const result = retryPhase(ps, 'builder');
    expect(result).toEqual(ps);
  });
});

// ── Task #17: Full-cycle completion logic ───────────────────────────

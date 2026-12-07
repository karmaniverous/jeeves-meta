/**
 * The owed-phase rule (#249, #253): one pure function of meta.json and
 * config that every surface uses to decide what a meta owes.
 *
 * @module phaseState/resolvePhaseState
 */

import type { MetaJson, PhaseState } from '../schema/index.js';
import { derivePhaseState } from './derivePhaseState.js';
import { isFullyFresh, retryAllFailed } from './phaseTransitions.js';

/**
 * Resolve the schedulable phase state of a meta from meta.json alone.
 *
 * Derives phase state, auto-retries failed phases, and applies Tier 1
 * cheap invalidation (no I/O): a meta with persisted, fully-fresh
 * _phaseState owes an architect phase when it has no _builder or its
 * _synthesisCount has reached architectEvery.
 *
 * The scheduler (selection) and the queue processor (execution) must both
 * use this function, so that a meta selected for a phase runs that phase
 * (#249).
 *
 * @param meta - The meta.json content.
 * @param architectEvery - Config: run architect every N cycles.
 * @returns The phase state to schedule and execute against.
 */
export function resolvePhaseState(
  meta: MetaJson,
  architectEvery: number,
): PhaseState {
  const ps = retryAllFailed(derivePhaseState(meta));

  if (!meta._phaseState || !isFullyFresh(ps)) return ps;

  const needsArchitect =
    !meta._builder || (meta._synthesisCount ?? 0) >= architectEvery;

  return needsArchitect
    ? { architect: 'pending', builder: 'stale', critic: 'stale' }
    : ps;
}

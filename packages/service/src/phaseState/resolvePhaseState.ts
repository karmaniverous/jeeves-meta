/**
 * The owed-phase rule (#249, #253): one pure function of meta.json and
 * config that every surface uses to decide what a meta owes.
 *
 * @module phaseState/resolvePhaseState
 */

import type {
  MetaConfig,
  MetaJson,
  PhaseName,
  PhaseState,
} from '../schema/index.js';
import { derivePhaseState } from './derivePhaseState.js';
import {
  getOwedPhase,
  invalidateArchitect,
  isFullyFresh,
  retryAllFailed,
} from './phaseTransitions.js';

/** The `_error.code` of a meta rejected for repeated empty briefs. */
export const EMPTY_BRIEF_REJECTED = 'EMPTY_BRIEF_REJECTED';

/** Why the rule made the architect owed. */
export type PhaseRuleReason = 'firstRun' | 'architectEvery';

/** What the rule decides for one meta. */
export interface ResolvedPhaseState {
  /** The phase state to schedule and execute against. */
  phaseState: PhaseState;
  /** The phase the meta owes, or null (fully fresh, or rejected). */
  owedPhase: PhaseName | null;
  /** Why the architect is owed, when the rule made it so. */
  reasons: PhaseRuleReason[];
  /** The meta is rejected (Decision 224) and owes nothing. */
  rejected: boolean;
}

/**
 * Whether a meta is rejected: its architect failed with
 * `EMPTY_BRIEF_REJECTED` (Decision 244).
 *
 * @param meta - The meta.json content.
 * @param phaseState - Its derived (stored) phase state.
 * @returns True when the meta is rejected.
 */
export function isRejected(meta: MetaJson, phaseState: PhaseState): boolean {
  return (
    phaseState.architect === 'failed' &&
    meta._error?.code === EMPTY_BRIEF_REJECTED
  );
}

/**
 * Whether the meta has a usable architect brief. A whitespace-only
 * `_builder` (an empty brief stored before 0.21, #232) counts as none
 * (Decision 284(b)).
 *
 * @param meta - The meta.json content.
 * @returns True when `_builder` holds non-whitespace text.
 */
export function hasBrief(meta: MetaJson): boolean {
  return (meta._builder ?? '').trim().length > 0;
}

/**
 * Resolve the schedulable phase state of a meta from meta.json alone
 * (Decisions 224, 244, 253, 258, 259, 284(b)).
 *
 * 1. Derives the phase state.
 * 2. A rejected meta owes nothing: its failed architect is not retried.
 * 3. Otherwise every failed phase is auto-retried.
 * 4. Tier 1, no I/O: a meta with no usable brief owes the architect,
 *    whatever its phase state (`firstRun`); a meta with persisted,
 *    fully-fresh `_phaseState` whose `_synthesisCount` has reached
 *    `architectEvery` owes the architect (`architectEvery`, guarded by
 *    Decision 162).
 *
 * Selection, execution and every status surface use this function, so a
 * meta selected for a phase runs that phase (#249).
 *
 * @param meta - The meta.json content.
 * @param config - Config; only `architectEvery` is read.
 * @returns The phase state, the owed phase and the reasons.
 */
export function resolvePhaseState(
  meta: MetaJson,
  config: Pick<MetaConfig, 'architectEvery'>,
): ResolvedPhaseState {
  const derived = derivePhaseState(meta);
  if (isRejected(meta, derived)) {
    return {
      phaseState: derived,
      owedPhase: null,
      reasons: [],
      rejected: true,
    };
  }

  let phaseState = retryAllFailed(derived);
  const reasons: PhaseRuleReason[] = [];

  if (!hasBrief(meta)) {
    reasons.push('firstRun');
    if (phaseState.architect === 'fresh' || phaseState.architect === 'stale') {
      phaseState = invalidateArchitect(phaseState);
    }
  } else if (
    meta._phaseState &&
    isFullyFresh(phaseState) &&
    (meta._synthesisCount ?? 0) >= config.architectEvery
  ) {
    reasons.push('architectEvery');
    phaseState = invalidateArchitect(phaseState);
  }

  return {
    phaseState,
    owedPhase: getOwedPhase(phaseState),
    reasons,
    rejected: false,
  };
}

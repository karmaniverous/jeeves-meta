/**
 * What the status surfaces (`GET /metas`, `GET /metas/:path`) report for
 * a meta's phases: the stored phase state and the owed phase from the
 * owed-phase rule (Decisions 253, 258). Pure.
 *
 * @module phaseState/phaseStatus
 */

import type {
  MetaConfig,
  MetaJson,
  PhaseName,
  PhaseState,
} from '../schema/index.js';
import { derivePhaseState } from './derivePhaseState.js';
import { resolvePhaseState } from './resolvePhaseState.js';

/** A meta's phases as a status surface shows them. */
export interface PhaseStatus {
  /** The stored phase state (a rejected meta reads `failed`). */
  phaseState: PhaseState;
  /** The phase the rule says it owes, or null. */
  owedPhase: PhaseName | null;
}

/**
 * The stored phase state, and the owed phase from the rule.
 *
 * @param meta - The meta.json content.
 * @param config - Config; only `architectEvery` is read.
 * @returns The phase state and owed phase to show.
 */
export function phaseStatus(
  meta: MetaJson,
  config: Pick<MetaConfig, 'architectEvery'>,
): PhaseStatus {
  return {
    phaseState: derivePhaseState(meta),
    owedPhase: resolvePhaseState(meta, config).owedPhase,
  };
}

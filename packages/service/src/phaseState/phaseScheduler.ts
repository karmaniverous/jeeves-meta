/**
 * Corpus-wide phase scheduler.
 *
 * Selects the highest-priority ready phase across all metas.
 * Metas whose last sequence failed rank last (Decision 283); then priority:
 * critic (band 1) \> builder (band 2) \> architect (band 3). Tiebreak
 * within band: weighted staleness (§3.9), then meta path (#264).
 *
 * @module phaseState/phaseScheduler
 */

import type { MetaEntry } from '../discovery/listMetas.js';
import type { MetaNode } from '../discovery/types.js';
import { computeEffectiveStaleness } from '../scheduling/weightedFormula.js';
import type { MetaJson, PhaseName, PhaseState } from '../schema/index.js';
import {
  getOwedPhase,
  getPriorityBand,
  isFullyFresh,
} from './phaseTransitions.js';
import { isRejected, resolvePhaseState } from './resolvePhaseState.js';

/** Order two nodes by meta path: the stable tiebreak (#264). */
function byPath(a: MetaNode, b: MetaNode): number {
  if (a.metaPath === b.metaPath) return 0;
  return a.metaPath < b.metaPath ? -1 : 1;
}

/** Input for phase candidate selection (from listMetas entries). */
export interface PhaseCandidateInput {
  node: MetaNode;
  meta: MetaJson;
  phaseState: PhaseState;
  actualStaleness: number;
  locked: boolean;
  disabled: boolean;
  isOverride?: boolean;
}

/**
 * Build phase candidates from listMetas entries.
 *
 * Resolves each meta's phase state via {@link resolvePhaseState}.
 * Used by the scheduler and the queue, status, preview and synthesize routes.
 */
export function buildPhaseCandidates(
  entries: MetaEntry[],
  architectEvery: number,
): PhaseCandidateInput[] {
  return entries.map((entry) => {
    return {
      node: entry.node,
      meta: entry.meta,
      phaseState: resolvePhaseState(entry.meta, { architectEvery }).phaseState,
      actualStaleness: entry.stalenessSeconds,
      locked: entry.locked,
      disabled: entry.disabled,
    };
  });
}

/** A candidate for phase-level scheduling. */
export interface PhaseCandidate {
  node: MetaNode;
  meta: MetaJson;
  phaseState: PhaseState;
  owedPhase: PhaseName;
  band: 1 | 2 | 3;
  /** Its last sequence failed (`_error` is set): it ranks last. */
  failed: boolean;
  actualStaleness: number;
  effectiveStaleness: number;
}

/**
 * Rank all eligible phase candidates by priority.
 *
 * Filters to pending phases, computes effective staleness, and sorts metas
 * whose last sequence failed after the others (Decision 283), then by band
 * (ascending: critic first), then effective staleness (descending).
 *
 * Used by selectPhaseCandidate (returns first) and the queue route (returns all).
 */
export function rankPhaseCandidates(
  metas: PhaseCandidateInput[],
  depthWeight: number,
): PhaseCandidate[] {
  // Filter to metas with a pending (scheduler-eligible) phase
  const eligible = metas.filter((m) => {
    if (m.locked) return false;
    if (m.disabled && !m.isOverride) return false;

    const owed = getOwedPhase(m.phaseState);
    if (!owed) return false;

    return m.phaseState[owed] === 'pending';
  });

  if (eligible.length === 0) return [];

  // Compute effective staleness for tiebreaking
  const withStaleness = computeEffectiveStaleness(
    eligible.map((m) => ({
      node: m.node,
      meta: m.meta,
      actualStaleness: m.actualStaleness,
    })),
    depthWeight,
  );

  // Build candidates with band info
  const candidates: PhaseCandidate[] = withStaleness.map((ws, i) => {
    const m = eligible[i];
    const owedPhase = getOwedPhase(m.phaseState)!;
    return {
      node: ws.node,
      meta: ws.meta,
      phaseState: m.phaseState,
      owedPhase,
      band: getPriorityBand(m.phaseState)!,
      failed: m.meta._error !== undefined,
      actualStaleness: ws.actualStaleness,
      effectiveStaleness: ws.effectiveStaleness,
    };
  });

  // Failed last, then band (ascending = critic first), then effective
  // staleness (descending), then meta path, so a tie ranks the same way
  // on every call (#264).
  candidates.sort((a, b) => {
    if (a.failed !== b.failed) return a.failed ? 1 : -1;
    if (a.band !== b.band) return a.band - b.band;
    if (a.effectiveStaleness !== b.effectiveStaleness)
      return b.effectiveStaleness - a.effectiveStaleness;
    return byPath(a.node, b.node);
  });

  return candidates;
}

/**
 * Select the best phase candidate across the corpus.
 *
 * @param metas - Array of (node, meta, phaseState, stalenessSeconds) tuples.
 * @param depthWeight - Config depthWeight for staleness tiebreak.
 * @returns The winning candidate, or null if no phase is ready.
 */
export function selectPhaseCandidate(
  metas: PhaseCandidateInput[],
  depthWeight: number,
): PhaseCandidate | null {
  return rankPhaseCandidates(metas, depthWeight)[0] ?? null;
}

/** Result of Tier 2 candidate selection. */
export interface Tier2Candidate {
  node: MetaNode;
  meta: MetaJson;
}

/**
 * Select all fully-fresh or rejected, non-disabled, non-locked metas sorted
 * by staleness (descending — stalest first) for Tier 2 change detection.
 * A rejected meta is scanned so that a change can lift it (Decision 244).
 */
export function selectAllTier2Candidates(
  metas: PhaseCandidateInput[],
): Tier2Candidate[] {
  return metas
    .filter(
      (m) =>
        !m.locked &&
        !m.disabled &&
        (isFullyFresh(m.phaseState) || isRejected(m.meta, m.phaseState)),
    )
    .sort(
      (a, b) => b.actualStaleness - a.actualStaleness || byPath(a.node, b.node),
    )
    .map((m) => ({ node: m.node, meta: m.meta }));
}

/**
 * Phase-state machine module.
 *
 * @module phaseState
 */

export { derivePhaseState } from './derivePhaseState.js';
export { applyDetection, detectChanges } from './detectChanges.js';
export { computeInvalidation } from './invalidate.js';
export {
  buildPhaseCandidates,
  type PhaseCandidate,
  type PhaseCandidateInput,
  rankPhaseCandidates,
  selectAllTier2Candidates,
  selectPhaseCandidate,
} from './phaseScheduler.js';
export { phaseStatus } from './phaseStatus.js';
export {
  architectSuccess,
  builderSuccess,
  criticSuccess,
  freshPhaseState,
  getOwedPhase,
  getPriorityBand,
  isFullyFresh,
  phaseFailed,
  phaseRunning,
} from './phaseTransitions.js';
export { resolvePhaseState } from './resolvePhaseState.js';

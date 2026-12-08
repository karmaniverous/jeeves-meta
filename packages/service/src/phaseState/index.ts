/**
 * Phase-state machine module.
 *
 * @module phaseState
 */

export { liftedPhaseState } from './assessChanges.js';
export { derivePhaseState } from './derivePhaseState.js';
export { applyDetection, detectChanges } from './detectChanges.js';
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
  getPriorityBand,
  isFullyFresh,
  phaseFailed,
  phaseRunning,
} from './phaseTransitions.js';
export {
  EMPTY_BRIEF_REJECTED,
  isRejected,
  resolvePhaseState,
} from './resolvePhaseState.js';

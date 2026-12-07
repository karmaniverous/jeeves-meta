/**
 * The per-phase executors of the phase-state machine. Each runs exactly
 * one phase on one meta, updates `_phaseState` via pure transitions, and
 * persists via the lock-staged write.
 *
 * @module orchestrator/runPhase
 */

export {
  persistPhaseState,
  type PhaseConfig,
  type PhaseResult,
} from './phaseCommon.js';
export { runArchitect } from './runArchitect.js';
export { runBuilder } from './runBuilder.js';
export { runCritic } from './runCritic.js';

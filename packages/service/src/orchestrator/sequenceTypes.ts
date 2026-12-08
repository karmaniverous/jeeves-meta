/**
 * The sequence runner's types: what it needs and what it reports.
 *
 * @module orchestrator/sequenceTypes
 */

import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import type { ProgressEvent } from '../progress/index.js';
import type { SequenceGuard } from '../queue/sequenceGuard.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaError, PhaseName } from '../schema/index.js';
import type { BuilderDecline } from './parseOutput.js';
import type { PhaseResult } from './phaseCommon.js';

/** Callback for synthesis progress events. */
export type PhaseProgressCallback = (
  event: ProgressEvent,
) => void | Promise<void>;

/** What the runner needs. */
export interface SequenceDeps {
  /** The live service config, read again before each phase (Decision 250). */
  config: ServiceConfig;
  executor: MetaExecutor;
  watcher: WatcherClient;
  /** The sequence guard (Decision 242). */
  guard: SequenceGuard;
  logger: MinimalLogger;
  onProgress?: PhaseProgressCallback;
  /**
   * Called as the sequence starts with the phase it owes first, so
   * `queue.current` is set for the whole sequence (Decision 256).
   */
  onSequenceStart?: (phase: PhaseName) => void;
  /** Called as each phase is about to run (`queue.current`). */
  onPhaseStart?: (phase: PhaseName) => void;
  /** Called between phases with the phase owed next (Decision 256). */
  onNextPhase?: (phase: PhaseName) => void;
  /**
   * The sequence's abort flag, checked before each phase and observed by
   * the executor (Decision 243).
   */
  signal?: AbortSignal;
  /** A scheduled pick that owed nothing is skipped next tick (227). */
  skipNextTick?: (metaPath: string) => void;
}

/** Why a sequence ended without running a phase, or that it ran. */
export type SequenceOutcome =
  | 'deleted'
  | 'guarded'
  | 'disabled'
  | 'settled'
  | 'locked'
  | 'owesNothing'
  | 'aborted'
  | 'ran';

/** One phase the sequence ran. */
export interface PhaseRun {
  phase: PhaseName;
  result: PhaseResult;
}

/** What a sequence did. */
export interface SequenceResult {
  /** The meta's `.meta` directory. */
  metaPath: string;
  outcome: SequenceOutcome;
  /** The phases that ran, in order. */
  phases: PhaseRun[];
  /** Whether a cycle completed: a critic success or a declined build. */
  cycleComplete: boolean;
  /** The builder declined, and why. */
  declined?: BuilderDecline;
  /** The error of the phase that failed. */
  error?: MetaError;
}

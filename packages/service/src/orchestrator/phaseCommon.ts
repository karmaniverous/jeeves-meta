/**
 * What the three phase runners share: their config and result types, the
 * lock-staged write, and the failure path.
 *
 * @module orchestrator/phaseCommon
 */

import { randomUUID } from 'node:crypto';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { computeEma } from '../ema.js';
import { toMetaError } from '../errors.js';
import { hashText } from '../inputs/index.js';
import type { MetaExecutor } from '../interfaces/index.js';
import { phaseFailed } from '../phaseState/index.js';
import type { ProgressEvent } from '../progress/index.js';
import type { ServiceConfig } from '../schema/config.js';
import type {
  MetaConfig,
  MetaError,
  MetaJson,
  PhaseName,
  PhaseState,
} from '../schema/index.js';
import type { BuilderDecline } from './parseOutput.js';

/**
 * Config a phase reads: core config plus the service's `defaultSteer` and
 * `emptyBriefRetries` (absent: the schema's default).
 */
export type PhaseConfig = MetaConfig &
  Partial<Pick<ServiceConfig, 'defaultSteer' | 'emptyBriefRetries'>>;

/** Callback for synthesis progress events. */
export type ProgressCallback = (event: ProgressEvent) => void | Promise<void>;

/** Result of running a single phase. */
export interface PhaseResult {
  /** Whether the phase executed (vs. was skipped). */
  executed: boolean;
  /** Updated phase state after execution. */
  phaseState: PhaseState;
  /** Updated meta.json content (if written). */
  updatedMeta?: MetaJson;
  /** Error if the phase failed. */
  error?: MetaError;
  /** Whether the full cycle is now complete (all phases fresh). */
  cycleComplete?: boolean;
  /** The builder declined, and why (Decision 235). */
  declined?: BuilderDecline;
}

/**
 * The token count a successful phase records: `_<phase>Tokens` and its
 * moving average `_<phase>TokensAvg` (#172), or nothing when the gateway
 * reported none, so the last known values stand (Decisions 251(d),
 * 292(c)).
 *
 * @param phase - The phase that ran.
 * @param tokens - Its tokens, if known.
 * @param current - The meta as read before the phase.
 * @returns The updates to merge.
 */
export function tokenUpdates(
  phase: PhaseName,
  tokens: number | undefined,
  current: MetaJson,
): Partial<MetaJson> {
  if (tokens === undefined) return {};
  const avg = `_${phase}TokensAvg` as const;
  return {
    [`_${phase}Tokens`]: tokens,
    [avg]: computeEma(tokens, current[avg]),
  };
}

/** Shared base options for all finalize calls. */
export interface FinalizeBase {
  metaPath: string;
  current: MetaJson;
  config: MetaConfig;
  structureHash: string;
}

/**
 * SHA-256 of the ancestor's `_builder` text, for observability.
 *
 * @param ancestorBuilder - The nearest ancestor's brief, if any.
 * @returns Its hash, or undefined when there is none.
 */
export function hashAncestorBuilder(
  ancestorBuilder: string | undefined,
): string | undefined {
  return ancestorBuilder ? hashText(ancestorBuilder) : undefined;
}

/** Write updated meta with phase state via lock staging. */
export async function persistPhaseState(
  base: FinalizeBase,
  phaseState: PhaseState,
  updates: Partial<MetaJson>,
): Promise<MetaJson> {
  const lockPath = join(base.metaPath, '.lock');
  const metaJsonPath = join(base.metaPath, 'meta.json');

  // An update of undefined removes the key (`_error`, `_emptyBrief`).
  const merged = Object.fromEntries(
    Object.entries({
      ...base.current,
      ...updates,
      _phaseState: phaseState,
      _structureHash: base.structureHash,
    }).filter(([, value]) => value !== undefined),
  ) as MetaJson;

  if (!merged._id) {
    merged._id = randomUUID();
  }

  await writeFile(lockPath, JSON.stringify(merged, null, 2) + '\n');
  await copyFile(lockPath, metaJsonPath);
  return merged;
}

/**
 * Handle phase failure (abort or error).
 *
 * Shared error path for all three phase executors. When the executor was
 * aborted, returns immediately without persisting (abort route handles it).
 * Otherwise, transitions the phase to failed and persists the error with
 * any additional updates (an architect attempt's `_inputs`, a builder's
 * recovered `_state`).
 */
export async function handlePhaseFailure(
  phase: PhaseName,
  err: unknown,
  executor: MetaExecutor,
  ps: PhaseState,
  base: FinalizeBase,
  additionalUpdates?: Partial<MetaJson>,
): Promise<PhaseResult> {
  if (executor.aborted) {
    return {
      executed: true,
      phaseState: phaseFailed(ps, phase),
      error: { step: phase, code: 'ABORT', message: 'Aborted by operator' },
    };
  }

  const error = toMetaError(phase, err);
  const failedPs = phaseFailed(ps, phase);

  await persistPhaseState(base, failedPs, {
    _error: error,
    ...additionalUpdates,
  });

  return { executed: true, phaseState: failedPs, error };
}

/** Options for a phase runner. */
export interface RunOptions {
  /**
   * The previous build's time, for the context of a meta built before 0.21
   * with no builder record (Decision 276). Until the sequence runner, the
   * orchestrator supplies the meta's `_generatedAt` as read before the phase.
   */
  previousBuildAt?: string;
}

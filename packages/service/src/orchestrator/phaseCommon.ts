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
import { SpawnAbortedError } from '../executor/SpawnAbortedError.js';
import { hashText } from '../inputs/index.js';
import type { MetaExecutor } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import { phaseFailed } from '../phaseState/index.js';
import type { ProgressEvent } from '../progress/index.js';
import { readMetaJson } from '../readMetaJson.js';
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
 * Config a phase reads: core config plus the service's `emptyBriefRetries`
 * and optional `defaultSteer` (Decision 251(h)).
 */
export type PhaseConfig = MetaConfig &
  Pick<ServiceConfig, 'emptyBriefRetries'> &
  Partial<Pick<ServiceConfig, 'defaultSteer'>>;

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
  /**
   * Whether the phase completed the cycle (a critic success leaving every
   * phase fresh, or a declined build); the runner counts and archives it.
   */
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
  /** The meta as the caller read it, before its work. */
  current: MetaJson;
  config: MetaConfig;
  structureHash: string;
  /** Who writes, for the #212 diagnostics (Decision 251(g)). */
  caller: string;
  /** Where the #212 diagnostics go. */
  logger?: MinimalLogger;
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

/**
 * `meta.json` as it is now, or the caller's copy when it cannot be read
 * (deleted or malformed mid-phase).
 */
async function readFresh(base: FinalizeBase): Promise<MetaJson> {
  try {
    return await readMetaJson(base.metaPath);
  } catch {
    return base.current;
  }
}

/**
 * Write updated meta with phase state via lock staging. The updates merge
 * onto `meta.json` as read at write time, not as the caller read it, so a
 * `PATCH` made meanwhile survives (Decision 242). Logs the #212
 * diagnostics: the caller, the on-disk and in-memory `_generatedAt`, and
 * whether `_content` changed; at `info` when the meta changed on disk
 * since the caller read it, else at `debug` (Decision 251(g)).
 */
export async function persistPhaseState(
  base: FinalizeBase,
  phaseState: PhaseState,
  updates: Partial<MetaJson>,
): Promise<MetaJson> {
  const lockPath = join(base.metaPath, '.lock');
  const metaJsonPath = join(base.metaPath, 'meta.json');
  const onDisk = await readFresh(base);

  // An update of undefined removes the key (`_error`, `_emptyBrief`).
  const merged = Object.fromEntries(
    Object.entries({
      ...onDisk,
      ...updates,
      _phaseState: phaseState,
      _structureHash: base.structureHash,
    }).filter(([, value]) => value !== undefined),
  ) as MetaJson;

  if (typeof merged._id !== 'string' || merged._id === '') {
    merged._id = randomUUID();
  }

  const changedOnDisk = onDisk._generatedAt !== base.current._generatedAt;
  base.logger?.[changedOnDisk ? 'info' : 'debug'](
    {
      caller: base.caller,
      path: base.metaPath,
      generatedAtOnDisk: onDisk._generatedAt ?? null,
      generatedAtInMemory: base.current._generatedAt ?? null,
      generatedAtWritten: merged._generatedAt ?? null,
      contentChanged: merged._content !== onDisk._content,
    },
    'persistPhaseState',
  );

  await writeFile(lockPath, JSON.stringify(merged, null, 2) + '\n');
  await copyFile(lockPath, metaJsonPath);
  return merged;
}

/** The error an aborted phase records (Decision 148). */
const ABORT_ERROR = {
  code: 'ABORT',
  message: 'Aborted by operator',
} as const;

/**
 * Handle phase failure (abort or error).
 *
 * Shared error path for all three phase executors. The runner is the only
 * writer of phase results (Decision 273(e)): the phase transitions to
 * failed and the error is persisted with any additional updates (an
 * architect attempt's `_inputs`, a builder's recovered `_state`). A phase
 * the operator aborted records `_error.code` `ABORT`.
 */
export async function handlePhaseFailure(
  phase: PhaseName,
  err: unknown,
  executor: MetaExecutor,
  ps: PhaseState,
  base: FinalizeBase,
  additionalUpdates?: Partial<MetaJson>,
): Promise<PhaseResult> {
  const aborted = executor.aborted === true || err instanceof SpawnAbortedError;
  const error: MetaError = aborted
    ? { step: phase, ...ABORT_ERROR }
    : toMetaError(phase, err);
  const failedPs = phaseFailed(ps, phase);

  const updatedMeta = await persistPhaseState(
    { ...base, caller: `${base.caller}:failure` },
    failedPs,
    { _error: error, ...additionalUpdates },
  );

  return { executed: true, phaseState: failedPs, updatedMeta, error };
}

/** Options for a phase runner. */
export interface RunOptions {
  /**
   * The previous build's time, for the context of a meta built before 0.21
   * with no builder record (Decision 276). Until the sequence runner, the
   * orchestrator supplies the meta's `_generatedAt` as read before the phase.
   */
  previousBuildAt?: string;
  /** The sequence's abort signal, passed to the spawn (Decision 243). */
  signal?: AbortSignal;
}

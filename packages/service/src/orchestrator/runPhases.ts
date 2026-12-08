/**
 * The sequence runner's phase loop (#257; Decisions 220, 239, 250, 275(b),
 * 276): runs each owed phase once under its staging lock, re-reading
 * `meta.json` and the live config before the next, completes the cycle
 * (`_synthesisCount`, and an archive snapshot unless the builder declined)
 * and writes any baseline still missing. Reads and writes `meta.json`.
 *
 * @module orchestrator/runPhases
 */

import { createSnapshot, pruneArchive } from '../archive/index.js';
import type { MetaNode } from '../discovery/types.js';
import { releaseLock } from '../lock.js';
import { derivePhaseState, resolvePhaseState } from '../phaseState/index.js';
import type { ResolvedPhaseState } from '../phaseState/resolvePhaseState.js';
import type { QueueEntry } from '../queue/index.js';
import { readMetaJson } from '../readMetaJson.js';
import { acquireRunnerLock, type RunnerLockResult } from '../runnerLock.js';
import type { MetaInputs, MetaJson, PhaseName } from '../schema/index.js';
import {
  type FinalizeBase,
  persistPhaseState,
  type PhaseResult,
} from './phaseCommon.js';
import { runArchitect, runBuilder, runCritic } from './runPhase.js';
import type {
  PhaseRun,
  SequenceDeps,
  SequenceOutcome,
  SequenceResult,
} from './sequenceTypes.js';

/** Phase runner dispatch map. */
const phaseRunners = {
  architect: runArchitect,
  builder: runBuilder,
  critic: runCritic,
} as const;

/** Where a sequence starts, once the runner's checks have passed. */
export interface SequenceStart {
  node: MetaNode;
  /** The owed-phase rule at sequence start; owes a phase. */
  rule: ResolvedPhaseState;
  /** The structure hash, from the scope walked at sequence start. */
  structureHash: string;
  /** `_generatedAt` as read at sequence start (Decision 276). */
  previousBuildAt?: string;
  /** The baselines the meta lacked at sequence start, written last. */
  baselines?: MetaInputs;
  entry: Pick<QueueEntry, 'origin'>;
}

/** The runner's own write of `meta.json` as just read. */
const finalizeBase = (
  metaPath: string,
  current: MetaJson,
  structureHash: string,
  caller: string,
  deps: SequenceDeps,
): FinalizeBase => ({
  metaPath,
  current,
  config: deps.config,
  structureHash,
  caller,
  logger: deps.logger,
});

/**
 * Take the meta's lock for the sequence's next write, logging why not
 * when it cannot be taken (Decisions 275(d), 300).
 *
 * @param metaPath - The meta's `.meta` directory.
 * @param deps - Service components (the logger and the abort signal).
 * @param log - The sequence's log fields.
 * @returns How taking it ended.
 */
export async function lockForSequence(
  metaPath: string,
  deps: Pick<SequenceDeps, 'logger' | 'signal'>,
  log: Record<string, unknown>,
): Promise<RunnerLockResult> {
  const result = await acquireRunnerLock(metaPath, { signal: deps.signal });
  if (result === 'otherProcess')
    deps.logger.info(log, 'Meta is locked by another process; sequence ended');
  if (result === 'timedOut')
    deps.logger.info(
      log,
      'Meta stayed locked by this service past the wait; sequence ended',
    );
  if (result === 'aborted')
    deps.logger.info(log, 'Sequence aborted while waiting for the lock');
  return result;
}

/**
 * Complete a cycle: count it for `architectEvery` and, unless the builder
 * declined, archive a snapshot (Decision 239). Runs under the phase's lock.
 */
async function completeCycle(
  node: MetaNode,
  result: PhaseResult,
  structureHash: string,
  deps: SequenceDeps,
): Promise<void> {
  const { metaPath } = node;
  const latest = await readMetaJson(metaPath);
  const updated = await persistPhaseState(
    finalizeBase(metaPath, latest, structureHash, 'cycleComplete', deps),
    result.phaseState,
    { _synthesisCount: (latest._synthesisCount ?? 0) + 1 },
  );
  if (result.declined) return;
  await createSnapshot(metaPath, updated);
  await pruneArchive(metaPath, deps.config.maxArchive);
}

/**
 * Write the baselines computed at sequence start that the meta still
 * lacks after its phases: a phase that ran wrote its own record, which
 * wins (Decisions 260, 269, 275(b)). Best effort: a failure is logged,
 * since the phases have already been saved; another holder's lock skips
 * it.
 */
async function writeMissingBaselines(
  node: MetaNode,
  structureHash: string,
  baselines: MetaInputs | undefined,
  deps: SequenceDeps,
): Promise<void> {
  const { metaPath } = node;
  if (!baselines) return;
  // Not aborted with the sequence: the baselines date from its start, so
  // they are written even after an abort (Decision 275(b)).
  const lock = await acquireRunnerLock(metaPath);
  if (lock !== 'taken') {
    deps.logger.info(
      { path: metaPath, lock },
      'Meta is locked; missing baselines not written',
    );
    return;
  }
  try {
    const latest = await readMetaJson(metaPath);
    const inputs: MetaInputs = {
      architect: latest._inputs?.architect ?? baselines.architect,
      builder: latest._inputs?.builder ?? baselines.builder,
    };
    if (
      inputs.architect === latest._inputs?.architect &&
      inputs.builder === latest._inputs?.builder
    )
      return;
    await persistPhaseState(
      finalizeBase(metaPath, latest, structureHash, 'baselines', deps),
      derivePhaseState(latest),
      { _inputs: inputs },
    );
  } catch (err) {
    deps.logger.warn(
      { path: metaPath, err },
      'Could not write missing baselines after a sequence',
    );
  } finally {
    releaseLock(metaPath);
  }
}

/**
 * Run the owed phases back to back. Each runs once; the loop stops at a
 * failure, a decline, a completed cycle, an abort, another holder's lock,
 * or a scheduled meta disabled meanwhile (Decision 250).
 *
 * @param start - Where the sequence starts.
 * @param deps - Service components.
 * @returns What the sequence did.
 */
export async function runPhases(
  start: SequenceStart,
  deps: SequenceDeps,
): Promise<SequenceResult> {
  const { node, structureHash, previousBuildAt, entry } = start;
  const { metaPath } = node;
  const log = { path: metaPath, origin: entry.origin };
  const phases: PhaseRun[] = [];
  const ran = new Set<PhaseName>();
  let { owedPhase } = start.rule;

  let stopped: SequenceOutcome = 'locked';
  while (owedPhase && !ran.has(owedPhase)) {
    // An abort between phases stops the sequence and fails nothing (243).
    if (deps.signal?.aborted) {
      deps.logger.info(log, 'Sequence aborted before its next phase');
      stopped = 'aborted';
      break;
    }
    const lock = await lockForSequence(metaPath, deps, log);
    if (lock !== 'taken') {
      stopped = lock === 'aborted' ? 'aborted' : 'locked';
      break;
    }
    let result: PhaseResult | undefined;
    let phase: PhaseName | null;
    try {
      // What the phase runs on is read under the lock, so a holder that
      // wrote while the runner waited is not overwritten (Decision 300).
      const meta = await readMetaJson(metaPath);
      const rule = resolvePhaseState(meta, deps.config);
      phase = rule.owedPhase;
      if (phase && !ran.has(phase) && !deps.signal?.aborted) {
        deps.onPhaseStart?.(phase);
        result = await phaseRunners[phase](
          node,
          meta,
          rule.phaseState,
          deps.config,
          deps.executor,
          deps.watcher,
          structureHash,
          deps.onProgress,
          deps.logger,
          { previousBuildAt, signal: deps.signal },
        );
        if (result.cycleComplete && !result.error) {
          await completeCycle(node, result, structureHash, deps);
        }
      }
    } finally {
      releaseLock(metaPath);
    }
    if (!phase || !result) {
      stopped = deps.signal?.aborted ? 'aborted' : 'owesNothing';
      if (stopped === 'aborted')
        deps.logger.info(log, 'Sequence aborted as its lock was taken');
      else if (phases.length === 0)
        deps.logger.info(log, 'Meta owes no phase once locked; sequence ended');
      break;
    }
    ran.add(phase);
    phases.push({ phase, result });
    if (result.error || result.declined || result.cycleComplete) break;

    const meta = await readMetaJson(metaPath);
    if (entry.origin === 'scheduled' && meta._disabled) {
      deps.logger.info(log, 'Meta disabled during its sequence; stopped');
      break;
    }
    ({ owedPhase } = resolvePhaseState(meta, deps.config));
    if (owedPhase) deps.onNextPhase?.(owedPhase);
  }

  if (phases.length === 0) {
    return { metaPath, outcome: stopped, phases, cycleComplete: false };
  }
  await writeMissingBaselines(node, structureHash, start.baselines, deps);
  const last = phases[phases.length - 1].result;
  return {
    metaPath,
    outcome: 'ran',
    phases,
    cycleComplete: Boolean(last.cycleComplete) && !last.error,
    declined: last.declined,
    error: last.error,
  };
}

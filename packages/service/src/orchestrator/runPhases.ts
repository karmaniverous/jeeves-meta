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
import { missingBaselines, readRelatedMetas } from '../inputs/index.js';
import { isLockedElsewhere, releaseLock, takeLock } from '../lock.js';
import { derivePhaseState, resolvePhaseState } from '../phaseState/index.js';
import type { ResolvedPhaseState } from '../phaseState/resolvePhaseState.js';
import type { QueueEntry } from '../queue/index.js';
import { readMetaJson } from '../readMetaJson.js';
import type { MetaJson, PhaseName } from '../schema/index.js';
import {
  type FinalizeBase,
  persistPhaseState,
  type PhaseResult,
} from './phaseCommon.js';
import { runArchitect, runBuilder, runCritic } from './runPhase.js';
import type {
  PhaseRun,
  SequenceDeps,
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
  /** `meta.json` as read at sequence start (a manual lift applied). */
  meta: MetaJson;
  /** The owed-phase rule over {@link SequenceStart.meta}; owes a phase. */
  rule: ResolvedPhaseState;
  /** The structure hash, from the scope walked at sequence start. */
  structureHash: string;
  /** `_generatedAt` as read at sequence start (Decision 276). */
  previousBuildAt?: string;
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
 * Write the baselines a meta still lacks (Decisions 260, 269), after the
 * builder's context has been built (Decision 275(b)). Best effort: a
 * failure is logged, since the phases have already been saved.
 */
async function writeMissingBaselines(
  node: MetaNode,
  structureHash: string,
  deps: SequenceDeps,
): Promise<void> {
  const { metaPath } = node;
  if (isLockedElsewhere(metaPath)) return;
  takeLock(metaPath);
  try {
    await writeBaselines(node, structureHash, deps);
  } catch (err) {
    deps.logger.warn(
      { path: metaPath, err },
      'Could not write missing baselines after a sequence',
    );
  } finally {
    releaseLock(metaPath);
  }
}

/** Read the meta and persist its missing baselines, if any. */
async function writeBaselines(
  node: MetaNode,
  structureHash: string,
  deps: SequenceDeps,
): Promise<void> {
  const { metaPath } = node;
  const latest = await readMetaJson(metaPath);
  const related = await readRelatedMetas(latest, node, {
    changedAt: Boolean(latest._content) && !latest._inputs?.builder,
  });
  const baselines = missingBaselines(latest, related, new Date().toISOString());
  if (!baselines) return;
  await persistPhaseState(
    finalizeBase(metaPath, latest, structureHash, 'baselines', deps),
    derivePhaseState(latest),
    { _inputs: baselines },
  );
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
  let meta = start.meta;
  let { phaseState, owedPhase } = start.rule;

  let aborted = false;
  while (owedPhase && !ran.has(owedPhase)) {
    const phase = owedPhase;
    // An abort between phases stops the sequence and fails nothing (243).
    if (deps.signal?.aborted) {
      deps.logger.info(log, 'Sequence aborted before its next phase');
      aborted = true;
      break;
    }
    // Only another holder's lock ends the sequence (Decision 275(d)).
    if (isLockedElsewhere(metaPath)) {
      deps.logger.info(log, 'Meta is locked by another holder; sequence ended');
      break;
    }
    takeLock(metaPath);
    let result: PhaseResult;
    try {
      deps.onPhaseStart?.(phase);
      result = await phaseRunners[phase](
        node,
        meta,
        phaseState,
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
    } finally {
      releaseLock(metaPath);
    }
    ran.add(phase);
    phases.push({ phase, result });
    if (result.error || result.declined || result.cycleComplete) break;

    meta = await readMetaJson(metaPath);
    if (entry.origin === 'scheduled' && meta._disabled) {
      deps.logger.info(log, 'Meta disabled during its sequence; stopped');
      break;
    }
    ({ phaseState, owedPhase } = resolvePhaseState(meta, deps.config));
    if (owedPhase) deps.onNextPhase?.(owedPhase);
  }

  if (phases.length === 0) {
    const outcome = aborted ? 'aborted' : 'locked';
    return { metaPath, outcome, phases, cycleComplete: false };
  }
  await writeMissingBaselines(node, structureHash, deps);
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

/**
 * The sequence runner (#257; Decisions 220, 227, 248, 250, 263, 265(c),
 * 275(d)): takes one dequeued meta and runs the phases it owes back to
 * back, holding it in the sequence guard, until it is fully fresh, a phase
 * fails, the builder declines, or the sequence stops. Each phase runs at
 * most once. Reads and writes `meta.json`; spawns through the executor.
 *
 * @module orchestrator/runSequence
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { buildMinimalNode } from '../discovery/buildMinimalNode.js';
import { getScopeFiles } from '../discovery/scope.js';
import type { MetaNode } from '../discovery/types.js';
import {
  isBuilt,
  missingBaselines,
  readRelatedMetas,
} from '../inputs/index.js';
import { releaseLock, resolveMetaDir } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import {
  derivePhaseState,
  isRejected,
  liftedPhaseState,
  resolvePhaseState,
} from '../phaseState/index.js';
import type { QueueEntry } from '../queue/index.js';
import { readMetaJson } from '../readMetaJson.js';
import {
  isLockedByOtherProcess,
  type RunnerLockResult,
} from '../runnerLock.js';
import type { MetaInputs, MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { handleEmptyScope, isEmptyScope } from './emptyScope.js';
import { persistPhaseState } from './phaseCommon.js';
import { lockForSequence, runPhases } from './runPhases.js';
import type {
  SequenceDeps,
  SequenceOutcome,
  SequenceResult,
} from './sequenceTypes.js';

/**
 * The baselines a meta lacks, computed from it as read at sequence start,
 * before any phase runs (Decisions 260, 269, 275(b), 281).
 */
async function startBaselines(
  meta: MetaJson,
  node: MetaNode,
  now: string,
): Promise<MetaInputs | undefined> {
  const related = await readRelatedMetas(meta, node, {
    changedAt: isBuilt(meta) && !meta._inputs?.builder,
  });
  return missingBaselines(meta, related, now);
}

/**
 * Run one dequeued meta's sequence. The checks run in Decision 248's
 * order: still a meta; already guarded; a manual trigger on a rejected
 * meta; scheduled and `_disabled`; empty scope; another holder's `.lock`;
 * owes nothing. Then each owed phase runs once.
 *
 * @param entry - The queue entry.
 * @param deps - Service components.
 * @returns What the sequence did.
 */
export async function runSequence(
  entry: Pick<QueueEntry, 'path' | 'origin'>,
  deps: SequenceDeps,
): Promise<SequenceResult> {
  const { config, watcher, guard, logger } = deps;
  const metaPath = normalizePath(resolveMetaDir(entry.path));
  const ended = (outcome: SequenceOutcome): SequenceResult => ({
    metaPath,
    outcome,
    phases: [],
    cycleComplete: false,
  });
  const log = { path: metaPath, origin: entry.origin };

  if (!existsSync(join(metaPath, 'meta.json'))) {
    logger.info(log, 'Queued meta no longer exists; sequence skipped');
    return ended('deleted');
  }
  if (!guard.enter(metaPath)) {
    logger.info(log, 'Meta is already in a sequence; skipped');
    return ended('guarded');
  }

  // The runner writes only under a lock it takes, and releases it after
  // each write. Another process's lock ends the sequence; an in-process
  // holder's (Tier 2, POST /synthesize) is waited for (275(d), 300).
  const lockFailed = (result: RunnerLockResult): SequenceResult =>
    ended(result === 'aborted' ? 'aborted' : 'locked');

  try {
    let meta = await readMetaJson(metaPath);
    // The previous build's time, before the architect stamps a new one
    // (Decision 276), and the time the sequence started.
    const previousBuildAt = meta._generatedAt;
    const startedAt = new Date().toISOString();
    // A manual trigger lifts a rejection with a fresh count (244, 254).
    const stored = derivePhaseState(meta);
    const lift = entry.origin === 'manual' && isRejected(meta, stored);
    // queue.current is set for the whole sequence (Decision 256).
    const first = lift
      ? 'architect'
      : resolvePhaseState(meta, config).owedPhase;
    if (first) deps.onSequenceStart?.(first);

    const node = await buildMinimalNode(metaPath, watcher);
    const { scopeFiles } = await getScopeFiles(node, watcher);
    const structureHash = computeStructureHash(scopeFiles);
    // Baselines from the meta as read now, written last (Decision 275(b)).
    const baselines = await startBaselines(meta, node, startedAt);

    if (lift) {
      const lock = await lockForSequence(metaPath, deps, log);
      if (lock !== 'taken') return lockFailed(lock);
      try {
        // Read again under the lock: a holder may have written meanwhile.
        meta = await readMetaJson(metaPath);
        const now = derivePhaseState(meta);
        if (isRejected(meta, now))
          meta = await persistPhaseState(
            {
              metaPath,
              config,
              structureHash,
              logger,
              current: meta,
              caller: 'manualLift',
            },
            liftedPhaseState(now),
            { _error: undefined, _emptyBrief: undefined },
          );
      } finally {
        releaseLock(metaPath);
      }
    }

    // Manual triggers bypass _disabled (Decision 263).
    if (entry.origin === 'scheduled' && meta._disabled) {
      logger.debug(log, 'Disabled meta; sequence skipped');
      return ended('disabled');
    }
    if (isEmptyScope(scopeFiles, node, meta)) {
      const lock = await lockForSequence(metaPath, deps, log);
      if (lock !== 'taken') return lockFailed(lock);
      try {
        await handleEmptyScope(node, meta, config, structureHash, logger);
      } finally {
        releaseLock(metaPath);
      }
      return ended('settled');
    }
    if (isLockedByOtherProcess(metaPath)) {
      logger.info(log, 'Meta is locked by another process; sequence ended');
      return ended('locked');
    }

    const rule = resolvePhaseState(meta, config);
    if (!rule.owedPhase) {
      if (entry.origin === 'scheduled') {
        // The picker and the runner share one rule, so this is a bug:
        // skip the path on the next tick only (Decision 227).
        logger.warn(log, 'Picked meta owes no phase; skipped next tick');
        deps.skipNextTick?.(metaPath);
      } else {
        logger.info(log, 'Triggered meta owes no phase');
      }
      return ended('owesNothing');
    }

    return await runPhases(
      {
        node,
        rule,
        structureHash,
        previousBuildAt,
        baselines,
        entry,
      },
      deps,
    );
  } finally {
    guard.leave(metaPath);
  }
}

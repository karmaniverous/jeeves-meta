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
import { isLockedElsewhere, resolveMetaDir } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import {
  derivePhaseState,
  isRejected,
  liftedPhaseState,
  resolvePhaseState,
} from '../phaseState/index.js';
import type { QueueEntry } from '../queue/index.js';
import { readMetaJson } from '../readMetaJson.js';
import { computeStructureHash } from '../structureHash.js';
import { handleEmptyScope, isEmptyScope } from './emptyScope.js';
import { persistPhaseState } from './phaseCommon.js';
import { runPhases } from './runPhases.js';
import type {
  SequenceDeps,
  SequenceOutcome,
  SequenceResult,
} from './sequenceTypes.js';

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

  try {
    let meta = await readMetaJson(metaPath);
    // The previous build's time, before the architect stamps a new one
    // (Decision 276).
    const previousBuildAt = meta._generatedAt;
    const node = await buildMinimalNode(metaPath, watcher);
    const { scopeFiles } = await getScopeFiles(node, watcher);
    const structureHash = computeStructureHash(scopeFiles);
    const base = { metaPath, config, structureHash, logger };

    // A manual trigger lifts a rejection with a fresh count (244, 254).
    const stored = derivePhaseState(meta);
    if (entry.origin === 'manual' && isRejected(meta, stored)) {
      meta = await persistPhaseState(
        { ...base, current: meta, caller: 'manualLift' },
        liftedPhaseState(stored),
        { _error: undefined, _emptyBrief: undefined },
      );
    }

    // Manual triggers bypass _disabled (Decision 263).
    if (entry.origin === 'scheduled' && meta._disabled) {
      logger.debug(log, 'Disabled meta; sequence skipped');
      return ended('disabled');
    }
    if (isEmptyScope(scopeFiles, node, meta)) {
      await handleEmptyScope(node, meta, config, structureHash, logger);
      return ended('settled');
    }
    if (isLockedElsewhere(metaPath)) {
      logger.info(log, 'Meta is locked by another holder; sequence ended');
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
      { node, meta, rule, structureHash, previousBuildAt, entry },
      deps,
    );
  } finally {
    guard.leave(metaPath);
  }
}

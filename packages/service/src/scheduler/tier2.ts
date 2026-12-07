/**
 * The scheduler's Tier 2 pass: change detection on fully fresh and rejected
 * metas, stalest first, stopping at the first that owes a phase. Each
 * scanned meta's findings are persisted, so the owed-phase rule sees them
 * (Decisions 238, 244, 253, 260, 269).
 *
 * @module scheduler/tier2
 */

import { getScopeFiles } from '../discovery/scope.js';
import type { MetaNode } from '../discovery/types.js';
import type { WatcherClient } from '../interfaces/index.js';
import { acquireLock, releaseLock } from '../lock.js';
import type { MinimalLogger } from '../logger/index.js';
import { persistPhaseState } from '../orchestrator/runPhase.js';
import {
  applyDetection,
  detectChanges,
  getPriorityBand,
  type PhaseCandidateInput,
  resolvePhaseState,
  selectAllTier2Candidates,
} from '../phaseState/index.js';
import { readMetaJson } from '../readMetaJson.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson, PhaseName } from '../schema/index.js';

/** A meta and the phase it owes, to enqueue. */
export interface TickCandidate {
  path: string;
  phase: PhaseName;
  band: number;
}

/** What a Tier 2 pass needs. */
export interface Tier2Deps {
  config: ServiceConfig;
  watcher: WatcherClient;
  logger: MinimalLogger;
}

/** What a Tier 2 pass did. */
export interface Tier2Result {
  /** The first scanned meta that owes a phase, or null. */
  hit: TickCandidate | null;
  /** Whether any meta.json was written. */
  wrote: boolean;
}

/**
 * Detect changes on one meta and persist what was found: the invalidated
 * phase state, any lifted rejection, and any missing baseline. A meta that
 * still owes nothing has its `_generatedAt` bumped, so it is scanned again
 * only after the others.
 *
 * @param node - The meta's node.
 * @param deps - Config, watcher and logger.
 * @returns The phase it now owes, or null.
 */
export async function scanMeta(
  node: MetaNode,
  deps: Tier2Deps,
): Promise<TickCandidate | null> {
  const { config, watcher, logger } = deps;
  const meta = await readMetaJson(node.metaPath);
  const { scopeFiles } = await getScopeFiles(node, watcher);
  const detection = await detectChanges(meta, node, config, scopeFiles);
  const rule = resolvePhaseState(applyDetection(meta, detection), config);

  const updates: Partial<MetaJson> = { ...detection.patch };
  if (detection.baselines) updates._inputs = detection.baselines;
  if (!rule.owedPhase) updates._generatedAt = new Date().toISOString();

  await persistPhaseState(
    {
      metaPath: node.metaPath,
      current: meta,
      config,
      structureHash: detection.structureHash,
    },
    detection.phaseState,
    updates,
  );

  if (!rule.owedPhase) return null;
  logger.info(
    {
      path: node.metaPath,
      architectChanges: detection.architectChanges,
      builderChanges: detection.builderChanges,
      lifted: detection.lifted,
    },
    'Tier 2 detected changes',
  );
  return {
    path: node.metaPath,
    phase: rule.owedPhase,
    // A meta that owes a phase has a band.
    band: getPriorityBand(rule.phaseState)!,
  };
}

/**
 * Run the Tier 2 pass over the scheduler's candidates: fully fresh and
 * rejected metas, stalest first, up to `tier2ScanLimit`, stopping at the
 * first that owes a phase. A locked meta is skipped.
 *
 * @param candidates - Every meta, with its resolved phase state.
 * @param deps - Config, watcher and logger.
 * @returns The first hit, and whether anything was written.
 */
export async function scanTier2(
  candidates: PhaseCandidateInput[],
  deps: Tier2Deps,
): Promise<Tier2Result> {
  const all = selectAllTier2Candidates(candidates);
  const limit = deps.config.tier2ScanLimit;
  if (all.length > limit) {
    deps.logger.debug(
      { total: all.length, limit },
      'Tier 2 scan limit reached, scanning subset',
    );
  }

  let wrote = false;
  for (const { node } of all.slice(0, limit)) {
    if (!acquireLock(node.metaPath)) continue;
    try {
      const hit = await scanMeta(node, deps);
      wrote = true;
      if (hit) return { hit, wrote };
    } finally {
      releaseLock(node.metaPath);
    }
  }
  return { hit: null, wrote };
}

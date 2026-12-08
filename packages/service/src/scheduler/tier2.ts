/**
 * The scheduler's Tier 2 pass: change detection on fully fresh and rejected
 * metas, stalest first, stopping at the first that owes a phase. Each
 * scanned meta's findings are persisted, unless the pass is a dry run, so
 * the owed-phase rule sees them (Decisions 238, 244, 253, 259, 260, 269).
 *
 * @module scheduler/tier2
 */

import type { MetaNode } from '../discovery/types.js';
import { acquireLock, releaseLock } from '../lock.js';
import type { MinimalLogger } from '../logger/index.js';
import {
  getPriorityBand,
  type PhaseCandidateInput,
  selectAllTier2Candidates,
} from '../phaseState/index.js';
import type { MetaJson, PhaseName } from '../schema/index.js';
import { type InspectDeps, inspectMeta, persistInspection } from './inspect.js';

/** A meta and the phase it owes, to enqueue. */
export interface TickCandidate {
  path: string;
  phase: PhaseName;
  band: number;
}

/** What a Tier 2 pass needs. */
export interface Tier2Deps extends InspectDeps {
  logger: MinimalLogger;
}

/** How a Tier 2 pass runs. */
export interface Tier2Options {
  /** Persist nothing and take no lock (`/preview`). */
  dryRun?: boolean;
  /** Stop scanning once `now()` reaches this time (epoch ms). */
  deadline?: number;
  /** The clock (epoch ms); defaults to `Date.now`. */
  now?: () => number;
  /**
   * Whether a sequence holds a meta path: such a meta is skipped
   * (Decision 282(f)).
   */
  isGuarded?: (metaPath: string) => boolean;
}

/** What a Tier 2 pass did. */
export interface Tier2Result {
  /** The first scanned meta that owes a phase, or null. */
  hit: TickCandidate | null;
  /** The hit's meta with its detection applied, or null. */
  hitMeta: MetaJson | null;
  /** Whether any meta.json was written. */
  wrote: boolean;
  /** Whether the deadline stopped the pass. */
  timedOut: boolean;
}

/** One scanned meta's outcome. */
interface Scan {
  hit: TickCandidate | null;
  meta: MetaJson;
}

/**
 * Detect changes on one meta and, unless a dry run, persist what was
 * found. A meta that still owes nothing has its `_generatedAt` bumped, so
 * it is scanned again only after the others.
 */
async function scan(
  node: MetaNode,
  deps: Tier2Deps,
  dryRun: boolean,
): Promise<Scan> {
  const inspection = await inspectMeta(node, deps);
  const { rule, detection } = inspection;
  if (!dryRun) {
    await persistInspection(
      inspection,
      deps.config,
      { caller: 'tier2', logger: deps.logger },
      rule.owedPhase ? {} : { _generatedAt: new Date().toISOString() },
    );
  }
  if (!rule.owedPhase) return { hit: null, meta: inspection.meta };
  deps.logger.info(
    {
      path: node.metaPath,
      architectChanges: detection.architectChanges,
      builderChanges: detection.builderChanges,
      lifted: detection.lifted,
      dryRun,
    },
    'Tier 2 detected changes',
  );
  return {
    hit: {
      path: node.metaPath,
      phase: rule.owedPhase,
      // A meta that owes a phase has a band.
      band: getPriorityBand(rule.phaseState)!,
    },
    meta: inspection.meta,
  };
}

/**
 * Detect changes on one meta and persist what was found: the invalidated
 * phase state, any lifted rejection, and any missing baseline. Under the
 * meta's lock, as the Tier 2 pass takes it; a locked meta is skipped.
 *
 * @param node - The meta's node.
 * @param deps - Config, watcher and logger.
 * @returns The phase it now owes, or null.
 */
export async function scanMeta(
  node: MetaNode,
  deps: Tier2Deps,
): Promise<TickCandidate | null> {
  if (!acquireLock(node.metaPath)) return null;
  try {
    return (await scan(node, deps, false)).hit;
  } finally {
    releaseLock(node.metaPath);
  }
}

/**
 * Run the Tier 2 pass over the scheduler's candidates: fully fresh and
 * rejected metas, stalest first, up to `tier2ScanLimit`, stopping at the
 * first that owes a phase or at the deadline. A locked meta, and one a
 * sequence holds, is skipped.
 *
 * @param candidates - Every meta, with its resolved phase state.
 * @param deps - Config, watcher and logger.
 * @param options - Dry run and deadline.
 * @returns The first hit, and whether anything was written.
 */
export async function scanTier2(
  candidates: PhaseCandidateInput[],
  deps: Tier2Deps,
  options: Tier2Options = {},
): Promise<Tier2Result> {
  const { dryRun = false, deadline, now = Date.now, isGuarded } = options;
  const all = selectAllTier2Candidates(candidates).filter(
    ({ node }) => !isGuarded?.(node.metaPath),
  );
  const limit = deps.config.tier2ScanLimit;
  if (all.length > limit) {
    deps.logger.debug(
      { total: all.length, limit },
      'Tier 2 scan limit reached, scanning subset',
    );
  }

  const result: Tier2Result = {
    hit: null,
    hitMeta: null,
    wrote: false,
    timedOut: false,
  };
  for (const { node } of all.slice(0, limit)) {
    if (deadline !== undefined && now() >= deadline) {
      result.timedOut = true;
      break;
    }
    if (dryRun) {
      const found = await scan(node, deps, true);
      if (found.hit) return { ...result, hit: found.hit, hitMeta: found.meta };
      continue;
    }
    if (!acquireLock(node.metaPath)) continue;
    try {
      const found = await scan(node, deps, false);
      result.wrote = true;
      if (found.hit) return { ...result, hit: found.hit, hitMeta: found.meta };
    } finally {
      releaseLock(node.metaPath);
    }
  }
  return result;
}

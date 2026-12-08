/**
 * The scheduler's selection function (Decisions 253, 259, 273(d), 275(a),
 * 283): Tier 2 change detection first (fully fresh and rejected metas,
 * stalest first, up to `tier2ScanLimit`, stopping at the first hit), then
 * Tier 1 over every owed meta, metas whose last sequence failed ranked
 * last. A deadline ends Tier 2 early with the Tier 1 answer, as does a
 * Tier 2 failure; a dry run persists nothing. Used by `/preview`,
 * `POST /synthesize` and the scheduler's tick, whose catch-up tick skips
 * Tier 2.
 *
 * @module scheduler/selectNext
 */

import type { MetaEntry } from '../discovery/listMetas.js';
import {
  buildPhaseCandidates,
  type PhaseCandidate,
  type PhaseCandidateInput,
  rankPhaseCandidates,
  resolvePhaseState,
} from '../phaseState/index.js';
import {
  scanTier2,
  type Tier2Deps,
  type Tier2Options,
  type Tier2Result,
} from './tier2.js';

/** How a selection runs. */
export interface SelectOptions extends Tier2Options {
  /** Skip Tier 2: a catch-up tick selects from Tier 1 alone (264). */
  skipTier2?: boolean;
}

/** What a selection found. */
export interface Selection {
  /** The meta and phase to run next, or null when nothing is owed. */
  winner: PhaseCandidate | null;
  /** Whether Tier 2 wrote any meta.json (the caller refreshes its cache). */
  wrote: boolean;
  /** Whether the deadline cut Tier 2 short. */
  timedOut: boolean;
}

/**
 * Select the meta and phase to run next.
 *
 * @param entries - Every meta, from the meta list.
 * @param deps - Config, watcher and logger.
 * @param options - Dry run, deadline, guarded paths, and whether to skip
 *   Tier 2.
 * @returns The winner, and what Tier 2 did.
 */
export async function selectNext(
  entries: MetaEntry[],
  deps: Tier2Deps,
  options: SelectOptions = {},
): Promise<Selection> {
  const { config } = deps;
  let candidates = buildPhaseCandidates(entries, config.architectEvery);
  const noScan: Tier2Result = {
    hit: null,
    hitMeta: null,
    wrote: false,
    timedOut: false,
  };
  const scanned = options.skipTier2
    ? Promise.resolve(noScan)
    : scanTier2(candidates, deps, options);
  const tier2 = await scanned.catch((err: unknown): Tier2Result => {
    // Tier 1 stands on its own: a failed scan (the watcher down, a meta
    // unreadable) costs the hit, not the answer. It may have written
    // before failing, so the caller refreshes its list.
    deps.logger.warn({ err }, 'Tier 2 failed; selecting from Tier 1');
    return { hit: null, hitMeta: null, wrote: true, timedOut: false };
  });
  const { hit, hitMeta } = tier2;
  if (hit && hitMeta) {
    // Tier 1 sees the hit as detected, persisted or not.
    candidates = candidates.map((c): PhaseCandidateInput =>
      c.node.metaPath === hit.path
        ? {
            ...c,
            meta: hitMeta,
            phaseState: resolvePhaseState(hitMeta, config).phaseState,
          }
        : c,
    );
  }
  return {
    winner: rankPhaseCandidates(candidates, config.depthWeight)[0] ?? null,
    wrote: tier2.wrote,
    timedOut: tier2.timedOut,
  };
}

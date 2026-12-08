/**
 * Queue management and abort handlers.
 *
 * - GET /queue — 3-layer queue model (current, pending, automatic)
 * - POST /queue/clear — remove pending entries
 * - POST /synthesize/abort — abort the current synthesis
 *
 * @module routes/queue
 */

import type { PhaseName } from '@karmaniverous/jeeves-meta-core';

import type { MetaHandlers } from '../api/handlerTypes.js';
import { finiteOrNull } from '../finiteOrNull.js';
import { resolveMetaDir } from '../lock.js';
import {
  buildPhaseCandidates,
  rankPhaseCandidates,
  resolvePhaseState,
} from '../phaseState/index.js';
import { readMetaJson } from '../readMetaJson.js';
import type { RouteDeps } from './index.js';

/**
 * The `queue`, `queueClear` and `abort` handlers.
 *
 * @param deps - Route dependencies.
 * @returns The handlers.
 */
export function createQueueHandlers(
  deps: RouteDeps,
): Pick<MetaHandlers, 'queue' | 'queueClear' | 'abort'> {
  const { queue } = deps;

  const listQueue = async () => {
    const currentPhase = queue.currentPhase;
    const pending = queue.items;

    // Compute owedPhase for each pending entry by reading meta state
    const enrichedPending = await Promise.all(
      pending.map(async (entry) => {
        try {
          const metaDir = resolveMetaDir(entry.path);
          const meta = await readMetaJson(metaDir);
          // Same rule as selection and execution (#249).
          const { owedPhase } = resolvePhaseState(meta, deps.config);
          return {
            path: entry.path,
            owedPhase,
            enqueuedAt: entry.enqueuedAt,
          };
        } catch {
          return {
            path: entry.path,
            owedPhase: null,
            enqueuedAt: entry.enqueuedAt,
          };
        }
      }),
    );

    // Compute automatic layer: all metas with a pending owed phase,
    // ranked by scheduler priority (computed on read, not persisted)
    let automatic: Array<{
      path: string;
      owedPhase: PhaseName;
      priorityBand: number;
      effectiveStaleness: number | null;
    }> = [];
    try {
      const metaResult = await deps.cache.get(deps.config, deps.watcher);
      const candidates = buildPhaseCandidates(
        metaResult.entries,
        deps.config.architectEvery,
      );
      const ranked = rankPhaseCandidates(candidates, deps.config.depthWeight);
      automatic = ranked.map((c) => ({
        path: c.node.metaPath,
        owedPhase: c.owedPhase,
        priorityBand: c.band,
        effectiveStaleness: finiteOrNull(c.effectiveStaleness),
      }));
    } catch {
      // If listing fails, automatic stays empty
    }

    return {
      current: currentPhase
        ? {
            path: currentPhase.path,
            phase: currentPhase.phase,
            startedAt: currentPhase.startedAt,
          }
        : null,
      pending: enrichedPending,
      automatic,
    };
  };

  /**
   * Abort the running sequence (Decisions 243, 256, 273(e)): set its abort
   * flag and abort the executor. The runner records an aborted phase and
   * keeps its `.lock`; between phases, the answer names the phase owed
   * next and nothing is marked failed.
   */
  const abort = () => {
    const currentPhase = queue.currentPhase;

    if (!currentPhase) return { status: 'idle' as const };

    queue.requestAbort();
    deps.executor?.abort();
    deps.logger.info(
      { path: currentPhase.path, phase: currentPhase.phase },
      'Synthesis aborted',
    );

    return {
      status: 'aborted' as const,
      path: currentPhase.path,
      phase: currentPhase.phase,
    };
  };

  return {
    queue: async () => ({ status: 200, body: await listQueue() }),
    queueClear: () =>
      Promise.resolve({ status: 200, body: { cleared: queue.clear() } }),
    abort: () => Promise.resolve({ status: 200, body: abort() }),
  };
}

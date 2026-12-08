/**
 * The queue worker: runs each dequeued entry through the sequence runner
 * with a fresh abort flag, keeps `queue.current` set for the whole
 * sequence (Decision 256), the service's stats and backoff, reports
 * progress, and refreshes the cached meta list after every sequence
 * (#248, Decision 237).
 *
 * @module queueWorker
 */

import type { Logger } from 'pino';

import type { MetaCache } from './cache.js';
import type { MetaExecutor, WatcherClient } from './interfaces/index.js';
import { runSequence } from './orchestrator/index.js';
import type { ProgressReporter } from './progress/index.js';
import type { QueueEntry, SynthesisQueue } from './queue/index.js';
import type { ServiceStats } from './routes/index.js';
import type { Scheduler } from './scheduler/index.js';
import type { ServiceConfig } from './schema/config.js';

/** What the queue worker needs. */
export interface QueueWorkerDeps {
  config: ServiceConfig;
  executor: MetaExecutor;
  watcher: WatcherClient;
  queue: SynthesisQueue;
  stats: ServiceStats;
  logger: Logger;
  progress: Pick<ProgressReporter, 'report'>;
  cache: Pick<MetaCache, 'invalidate'>;
  scheduler: Pick<Scheduler, 'resetBackoff' | 'skipNextTick'>;
}

/** A meta path as the reports name it: its owner directory. */
const ownerOf = (path: string): string => path.replace(/\/?\.meta\/?$/, '');

/**
 * Create the function the queue runs for each dequeued entry.
 *
 * @param deps - Service components.
 * @returns The per-entry worker.
 */
export function createSynthesizeFn(
  deps: QueueWorkerDeps,
): (entry: QueueEntry) => Promise<void> {
  const { queue, stats, logger, progress, cache, scheduler } = deps;
  return async (entry: QueueEntry): Promise<void> => {
    const startMs = Date.now();
    const ownerPath = ownerOf(entry.path);

    // A fresh abort flag for each sequence (Decision 256).
    const signal = queue.beginSequence();

    try {
      const result = await runSequence(entry, {
        config: deps.config,
        executor: deps.executor,
        watcher: deps.watcher,
        guard: queue.guard,
        logger,
        signal,
        onSequenceStart: (phase) => {
          queue.setCurrentPhase(ownerPath, phase);
        },
        onPhaseStart: (phase) => {
          queue.setCurrentPhase(ownerPath, phase);
        },
        onNextPhase: (phase) => {
          queue.setNextPhase(phase);
        },
        onProgress: async (evt) => {
          // Token stats from phase completions
          if (evt.type === 'phase_complete') {
            if (evt.tokens !== undefined) {
              stats.totalTokens += evt.tokens;
            } else {
              logger.warn(
                { path: ownerPath, phase: evt.phase },
                'Token count unavailable (session lookup may have timed out)',
              );
            }
          }
          await progress.report(evt);
        },
        skipNextTick: (path) => {
          scheduler.skipNextTick(path);
        },
      });

      // Every sequence may write meta.json, even one that runs no phase (an
      // empty-scope settle, a manual lift), so the cached list never
      // outlives a phase write (#248, Decision 237).
      cache.invalidate();

      if (result.phases.length === 0) {
        logger.debug(
          { path: ownerPath, outcome: result.outcome },
          'Sequence ran no phase',
        );
        return;
      }

      // A completed cycle counts once, with the sequence's duration; errors
      // and tokens count per phase (Decisions 275(e), 279(c), 284(c)).
      if (result.cycleComplete) {
        stats.totalSyntheses++;
        stats.lastCycleDurationMs = Date.now() - startMs;
        stats.lastCycleAt = new Date().toISOString();
      }

      // Reset backoff on any successful phase (Decision 240).
      if (result.phases.some((p) => !p.result.error)) scheduler.resetBackoff();

      if (result.error) {
        stats.totalErrors++;
        await progress.report({
          type: 'error',
          path: ownerPath,
          phase: result.error.step,
          error: result.error.message,
        });
      }
    } catch (err) {
      cache.invalidate();
      stats.totalErrors++;
      const message = err instanceof Error ? err.message : String(err);
      await progress.report({
        type: 'error',
        path: ownerPath,
        error: message,
      });
      throw err;
    }
  };
}

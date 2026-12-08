/**
 * The queue worker: runs one dequeued meta through the orchestrator, keeps
 * the service's stats and `queue.current`, reports progress, and refreshes
 * the cached meta list after every orchestration (#248, Decision 237).
 * Replaced by the sequence runner in 0.21.0 Dev Plan task 39.
 *
 * @module queueWorker
 */

import type { Logger } from 'pino';

import type { MetaCache } from './cache.js';
import type { GatewayExecutor } from './executor/index.js';
import type { WatcherClient } from './interfaces/index.js';
import { orchestratePhase } from './orchestrator/index.js';
import type { ProgressReporter } from './progress/index.js';
import type { SynthesisQueue } from './queue/index.js';
import type { ServiceStats } from './routes/index.js';
import type { Scheduler } from './scheduler/index.js';
import type { ServiceConfig } from './schema/config.js';

/** What the queue worker needs. */
export interface QueueWorkerDeps {
  config: ServiceConfig;
  executor: GatewayExecutor;
  watcher: WatcherClient;
  queue: SynthesisQueue;
  stats: ServiceStats;
  logger: Logger;
  progress: Pick<ProgressReporter, 'report'>;
  cache: Pick<MetaCache, 'invalidate'>;
  scheduler: Pick<Scheduler, 'resetBackoff'>;
}

/**
 * Create the function the queue runs for each dequeued path.
 *
 * @param deps - Service components.
 * @returns The per-path worker.
 */
export function createSynthesizeFn(
  deps: QueueWorkerDeps,
): (path: string) => Promise<void> {
  const {
    config,
    executor,
    watcher,
    queue,
    stats,
    logger,
    progress,
    cache,
    scheduler,
  } = deps;
  return async (path: string): Promise<void> => {
    const startMs = Date.now();
    // Strip .meta suffix for human-readable progress reporting
    const ownerPath = path.replace(/\/?\.meta\/?$/, '');
    // Held for the whole orchestration (Decision 242).
    queue.guard.enter(path);

    try {
      // Track whether synthesis_start has been emitted (deferred until
      // a phase actually begins, avoiding orphan "Started" messages
      // when the meta is skipped/locked/fresh). See #165.
      const result = await orchestratePhase(
        config,
        executor,
        watcher,
        path,
        async (evt) => {
          // Wire current-phase tracking for GET /queue and POST /synthesize/abort
          if (evt.type === 'phase_start' && evt.phase) {
            queue.setCurrentPhase(ownerPath, evt.phase);
          }
          // Track token stats from phase completions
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
        logger,
      );

      // Every orchestration may write meta.json, even one that runs no
      // phase (an empty-scope settle, a skipUnchanged bump), so the cached
      // list never outlives a phase write (#248, Decision 237).
      cache.invalidate();

      const durationMs = Date.now() - startMs;

      if (!result.executed) {
        logger.debug(
          { path: ownerPath },
          'Phase skipped (fully fresh or locked)',
        );
        return;
      }

      // Update stats
      stats.totalSyntheses++;
      stats.lastCycleDurationMs = durationMs;
      stats.lastCycleAt = new Date().toISOString();

      const phaseResult = result.phaseResult;
      if (phaseResult?.error) {
        stats.totalErrors++;
        await progress.report({
          type: 'error',
          path: ownerPath,
          phase: phaseResult.error.step,
          error: phaseResult.error.message,
        });
      } else {
        // Task #9: Reset backoff on ANY successful phase execution
        scheduler.resetBackoff();
      }

      // Note: synthesis_complete is no longer emitted; the phaseEnd template
      // for the final critic phase serves as the completion signal (#129).
    } catch (err) {
      stats.totalErrors++;
      const message = err instanceof Error ? err.message : String(err);
      await progress.report({
        type: 'error',
        path: ownerPath,
        error: message,
      });
      throw err;
    } finally {
      queue.guard.leave(path);
    }
  };
}

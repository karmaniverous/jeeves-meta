/**
 * Graceful shutdown handler (Decision 272): on SIGTERM/SIGINT, stops the
 * scheduler, aborts the running sequence as an operator abort does, waits
 * briefly for the runner to record the aborted phase, closes the server
 * and exits.
 *
 * @module shutdown
 */

import type { Logger } from 'pino';

import type { GatewayExecutor } from '../executor/index.js';
import type { SynthesisQueue } from '../queue/index.js';
import type { RouteDeps } from '../routes/index.js';
import type { Scheduler } from '../scheduler/index.js';

/**
 * How long shutdown waits for the runner to record an aborted phase. The
 * executor notices an abort at its next poll (5 s apart by default).
 */
export const SHUTDOWN_ABORT_WAIT_MS = 10_000;

/** What shutdown needs. */
export interface ShutdownDeps {
  server: { close: () => Promise<void> };
  scheduler: Pick<Scheduler, 'stop'> | null;
  queue: Pick<SynthesisQueue, 'close'>;
  executor?: Pick<GatewayExecutor, 'abort'>;
  logger: Logger;
  routeDeps?: Pick<RouteDeps, 'shuttingDown'>;
  /** Optional cleanup callback (e.g., stop health check). */
  onShutdown?: () => void;
  /** How long to wait for the runner. Default {@link SHUTDOWN_ABORT_WAIT_MS}. */
  abortWaitMs?: number;
  /** Ends the process. Default `process.exit`. */
  exit?: (code: number) => void;
}

/**
 * Shut down: stop the scheduler, abort the running sequence and wait for
 * its runner (bounded), close the server, exit. The interrupted phase is
 * recorded failed (`ABORT`) and retried after restart; a runner that does
 * not finish in time leaves its `.lock`, which start-up cleans.
 *
 * @param deps - Service components.
 * @param signal - The signal received.
 */
export async function shutdown(
  deps: ShutdownDeps,
  signal: string,
): Promise<void> {
  deps.logger.info({ signal }, 'Shutdown signal received');

  // Signal stopping state to /status
  if (deps.routeDeps) deps.routeDeps.shuttingDown = true;
  deps.onShutdown?.();

  // 1. Stop scheduler (no new ticks)
  deps.scheduler?.stop();

  // 2. Abort the running sequence; dequeue nothing more.
  const ended = deps.queue.close();
  deps.executor?.abort();
  const waitMs = deps.abortWaitMs ?? SHUTDOWN_ABORT_WAIT_MS;
  let timer: NodeJS.Timeout | undefined;
  const timedOut = await Promise.race([
    ended.then(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => {
        resolve(true);
      }, waitMs);
    }),
  ]);
  clearTimeout(timer);
  if (timedOut) {
    deps.logger.warn(
      { waitMs },
      'Running sequence did not end in time; exiting anyway',
    );
  }

  // 3. Close server
  try {
    await deps.server.close();
    deps.logger.info('HTTP server closed');
  } catch (err) {
    deps.logger.error(err, 'Error closing HTTP server');
  }

  (deps.exit ?? process.exit)(0);
}

/**
 * Register shutdown handlers for SIGTERM and SIGINT; the first signal wins.
 *
 * @param deps - Service components.
 */
export function registerShutdownHandlers(deps: ShutdownDeps): void {
  let shuttingDown = false;
  const onSignal = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    void shutdown(deps, signal);
  };
  process.on('SIGTERM', () => {
    onSignal('SIGTERM');
  });
  process.on('SIGINT', () => {
    onSignal('SIGINT');
  });
}

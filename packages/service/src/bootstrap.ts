/**
 * Service bootstrap — wire up all components and start listening.
 *
 * @module bootstrap
 */

import { watchFile } from 'node:fs';

import { type ConfigApplyHandler, getBindAddress } from '@karmaniverous/jeeves';

import { MetaCache } from './cache.js';
import { createDeprecationWarner } from './configDeprecations.js';
import {
  applyHotReloadedConfig,
  registerConfigHotReloadRuntime,
} from './configHotReload.js';
import { loadServiceConfig } from './configLoader.js';
import { GatewayExecutor } from './executor/index.js';
import { cleanupStaleLocks } from './lock.js';
import { createLogger } from './logger/index.js';
import { ProgressReporter } from './progress/index.js';
import { SynthesisQueue } from './queue/index.js';
import { createSynthesizeFn } from './queueWorker.js';
import type { RouteDeps, ServiceStats } from './routes/index.js';
import { WatcherHealthCheck } from './rules/healthCheck.js';
import { RuleRegistrar } from './rules/index.js';
import { verifyRuleApplication } from './rules/verify.js';
import { Scheduler } from './scheduler/index.js';
import { type ServiceConfig } from './schema/config.js';
import { createServer } from './server.js';
import { registerShutdownHandlers } from './shutdown/index.js';
import { SdkWatcherClient } from './watcher-client/index.js';

/**
 * Compute per-cycle token total from a completed meta.
 *
 * Exported for testing.
 *
 * Uses `_synthesisCount` as a discriminator: after increment by `runCritic`,
 * a value of 1 means architect ran this cycle (was 0 pre-increment),
 * so all three phase token fields are summed. A value \> 1 means architect
 * was skipped (cached brief reused), so only builder + critic are summed.
 */
export function computeCycleTokens(meta: Record<string, unknown>): number {
  const builderTokens = (meta._builderTokens as number | undefined) ?? 0;
  const criticTokens = (meta._criticTokens as number | undefined) ?? 0;
  const architectRan =
    ((meta._synthesisCount as number | undefined) ?? 1) === 1;
  const architectTokens = architectRan
    ? ((meta._architectTokens as number | undefined) ?? 0)
    : 0;
  return architectTokens + builderTokens + criticTokens;
}

/**
 * Bootstrap the service: create logger, build server, start listening,
 * wire scheduler, queue processing, rule registration, config hot-reload,
 * startup lock cleanup, and shutdown.
 *
 * @param config - Validated service configuration.
 * @param configPath - Optional path to config file for hot-reload.
 * @param configApply - Core config apply handler bound to `configPath`,
 *   backing POST /config/apply.
 */
export async function startService(
  config: ServiceConfig,
  configPath?: string,
  configApply?: ConfigApplyHandler,
): Promise<void> {
  const logger = createLogger({
    level: config.logging.level,
    file: config.logging.file,
  });

  // Deprecated keys warn once per process, at start-up or a later reload.
  const warnDeprecated = createDeprecationWarner(logger);
  warnDeprecated(config);

  // Wire synthesis executor + watcher
  const watcher = new SdkWatcherClient({ baseUrl: config.watcherUrl });
  const executor = new GatewayExecutor({
    gatewayUrl: config.gatewayUrl,
    apiKey: config.gatewayApiKey,
    workspaceDir: config.workspaceDir,
    stagingRetries: config.stagingRetries,
    stagingRetryDelayMs: config.stagingRetryDelayMs,
  });

  // Runtime stats (mutable, shared with routes)
  const stats: ServiceStats = {
    totalSyntheses: 0,
    totalTokens: 0,
    totalErrors: 0,
    lastCycleDurationMs: null,
    lastCycleAt: null,
  };

  const queue = new SynthesisQueue(logger);
  const cache = new MetaCache();

  // Scheduler (needs watcher for discovery)
  const scheduler = new Scheduler(config, queue, logger, watcher, cache);

  const routeDeps: RouteDeps = {
    config,
    logger,
    queue,
    watcher,
    scheduler,
    stats,
    cache,
    ready: false,
    executor,
    configPath,
    configApply,
  };

  registerConfigHotReloadRuntime({
    config,
    logger,
    scheduler,
  });

  const server = createServer({
    logger,
    deps: routeDeps,
  });

  // Start HTTP server
  const bindAddress = getBindAddress('meta');
  try {
    await server.listen({ port: config.port, host: bindAddress });
    logger.info({ port: config.port, host: bindAddress }, 'Service listening');
  } catch (err) {
    logger.error(err, 'Failed to start service');
    process.exit(1);
  }

  // Progress reporter — uses shared config reference so hot-reload propagates
  const progress = new ProgressReporter(config, logger);

  // Wire queue processing — execute one phase per dequeue (phase-state machine)
  const synthesizeFn = createSynthesizeFn({
    config,
    executor,
    watcher,
    queue,
    stats,
    logger,
    progress,
    cache,
    scheduler,
  });

  // Auto-process queue when new items arrive
  queue.onEnqueue(() => {
    void queue.processQueue(synthesizeFn);
  });

  // Startup: clean stale locks (gap #16). Through the cache, so the first
  // GET /status after start-up answers without a second walk.
  try {
    const metaResult = await cache.get(config, watcher);
    const metaPaths = metaResult.entries.map((e) => e.node.metaPath);
    cleanupStaleLocks(metaPaths, logger);
  } catch (err) {
    logger.warn({ err }, 'Could not clean stale locks (watcher may be down)');
  }

  // Start scheduler
  scheduler.start();

  // Rule registration (fire-and-forget with retries) + post-registration verification
  const registrar = new RuleRegistrar(config, logger, watcher);
  scheduler.setRegistrar(registrar);
  routeDeps.registrar = registrar;
  void registrar.register().then(
    () => {
      routeDeps.ready = true;
      void verifyRuleApplication(watcher, logger);
    },
    () => {
      // Registration failed after max retries — mark ready anyway
      routeDeps.ready = true;
    },
  );

  // Periodic watcher health check (independent of scheduler)
  const healthCheck = new WatcherHealthCheck({
    watcherUrl: config.watcherUrl,
    intervalMs: config.watcherHealthIntervalMs,
    registrar,
    logger,
  });
  healthCheck.start();

  // Config hot-reload (gap #12, expanded #32)
  if (configPath) {
    watchFile(configPath, { interval: 5000 }, () => {
      try {
        const reloaded = loadServiceConfig(configPath);
        warnDeprecated(reloaded);
        applyHotReloadedConfig(reloaded);
      } catch (err) {
        logger.warn({ err }, 'Config hot-reload failed');
      }
    });
  }

  // Shutdown handlers
  registerShutdownHandlers({
    server,
    scheduler,
    queue,
    logger,
    routeDeps,
    onShutdown: () => {
      healthCheck.stop();
    },
  });

  logger.info('Service fully initialized');
}

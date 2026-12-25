/**
 * Shared live config hot-reload support.
 *
 * Used by both file-watch reloads in bootstrap and POST /config/apply
 * via the component descriptor's onConfigApply callback. Each loaded config
 * is checked for deprecated keys, with one warning per process. Secrets are
 * redacted in the log.
 *
 * @module configHotReload
 */

import { redactConfig } from '@karmaniverous/jeeves';
import type { Logger } from 'pino';

import { createDeprecationWarner } from './configDeprecations.js';
import { CONFIG_REDACTION } from './configRedaction.js';
import type { Scheduler } from './scheduler/index.js';
import type { ServiceConfig } from './schema/config.js';

/**
 * Fields that require a service restart to take effect.
 *
 * Shared between the descriptor's `onConfigApply` and the file-watcher
 * hot-reload in `bootstrap.ts`.
 */
export const RESTART_REQUIRED_FIELDS = [
  'port',
  'watcherUrl',
  'gatewayUrl',
  'gatewayApiKey',
] as const;

interface ConfigHotReloadRuntime {
  config: ServiceConfig;
  logger: Logger;
  scheduler: Scheduler | null;
}

let runtime: ConfigHotReloadRuntime | null = null;

/**
 * Warns about deprecated keys once per registered runtime (Decision 222);
 * the service registers one runtime per process, so once per process.
 */
let warnDeprecated: ((config: ServiceConfig) => void) | null = null;

/**
 * Register the active service runtime for config-apply hot reload, and warn
 * about deprecated keys in its start-up config.
 */
export function registerConfigHotReloadRuntime(
  nextRuntime: ConfigHotReloadRuntime,
): void {
  runtime = nextRuntime;
  warnDeprecated = createDeprecationWarner(nextRuntime.logger);
  warnDeprecated(nextRuntime.config);
}

/** Clear the registered runtime. Primarily for tests. */
export function clearConfigHotReloadRuntime(): void {
  runtime = null;
  warnDeprecated = null;
}

/** Apply hot-reloadable config changes to the live shared config object. */
export function applyHotReloadedConfig(newConfig: ServiceConfig): void {
  if (!runtime) return;

  const { config, logger, scheduler } = runtime;
  warnDeprecated?.(newConfig);

  const loggedOld = redactConfig(config, CONFIG_REDACTION);
  const loggedNew = redactConfig(newConfig, CONFIG_REDACTION);
  for (const field of RESTART_REQUIRED_FIELDS) {
    if (config[field] !== newConfig[field]) {
      logger.warn(
        { field, oldValue: loggedOld[field], newValue: loggedNew[field] },
        'Config field changed but requires restart to take effect',
      );
    }
  }

  if (newConfig.schedule !== config.schedule) {
    scheduler?.updateSchedule(newConfig.schedule);
    config.schedule = newConfig.schedule;
    logger.info({ schedule: newConfig.schedule }, 'Schedule hot-reloaded');
  }

  if (newConfig.logging.level !== config.logging.level) {
    logger.level = newConfig.logging.level;
    config.logging.level = newConfig.logging.level;
    logger.info({ level: newConfig.logging.level }, 'Log level hot-reloaded');
  }

  const restartSet = new Set<string>(RESTART_REQUIRED_FIELDS);
  // Keys in either config: an optional key removed from the new config
  // (e.g. `defaultSteer`) is unset in the live one.
  const keys = new Set([...Object.keys(config), ...Object.keys(newConfig)]);
  for (const key of keys) {
    if (restartSet.has(key) || key === 'logging' || key === 'schedule') {
      continue;
    }

    const oldVal = (config as Record<string, unknown>)[key];
    const nextVal = (newConfig as Record<string, unknown>)[key];
    if (JSON.stringify(oldVal) !== JSON.stringify(nextVal)) {
      if (nextVal === undefined) {
        Reflect.deleteProperty(config, key);
      } else {
        (config as Record<string, unknown>)[key] = nextVal;
      }
      logger.info({ field: key }, 'Config field hot-reloaded');
    }
  }
}

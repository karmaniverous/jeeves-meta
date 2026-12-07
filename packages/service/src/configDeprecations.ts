/**
 * One-time warnings for deprecated service config keys: `metaArchiveProperty`
 * is accepted and ignored in 0.21.0, and removed in 4.0.0 (#233, Decision
 * 222). Logs only; no I/O.
 *
 * @module configDeprecations
 */

import type { Logger } from 'pino';

import type { ServiceConfig } from './schema/config.js';

/** The warning logged once when a config sets `metaArchiveProperty`. */
export const META_ARCHIVE_PROPERTY_DEPRECATION =
  'metaArchiveProperty is deprecated and ignored: the service no longer registers the meta-archive rule. Remove it from the config; 4.0.0 removes the key. See guides/migrating-to-0.21.md.';

/**
 * Create a checker that warns about deprecated keys at most once for the
 * life of the process, however often the config is loaded or reloaded.
 *
 * @param logger - Where the warning goes.
 * @returns A function to call with each loaded config.
 */
export function createDeprecationWarner(
  logger: Pick<Logger, 'warn'>,
): (config: Pick<ServiceConfig, 'metaArchiveProperty'>) => void {
  let warned = false;
  return (config) => {
    if (warned || config.metaArchiveProperty === undefined) return;
    warned = true;
    logger.warn(
      { key: 'metaArchiveProperty' },
      META_ARCHIVE_PROPERTY_DEPRECATION,
    );
  };
}

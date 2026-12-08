/**
 * The tick's auto-seed step (#231; Decisions 249, 264): run the auto-seed
 * pass and name at most one seeded meta to enqueue directly; the rest are
 * picked by later ticks. Creates `.meta/` directories through the seeder.
 *
 * @module scheduler/seedOne
 */

import type { WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import type { ServiceConfig } from '../schema/config.js';
import { autoSeedPass } from '../seed/index.js';

/**
 * Run the auto-seed pass.
 *
 * @param config - Service config (`autoSeed`).
 * @param watcher - Watcher client.
 * @param logger - Logger.
 * @returns The first meta seeded, to enqueue, or null.
 */
export async function seedOne(
  config: Pick<ServiceConfig, 'autoSeed'>,
  watcher: WatcherClient,
  logger: MinimalLogger,
): Promise<string | null> {
  if (config.autoSeed.length === 0) return null;
  try {
    const result = await autoSeedPass(config.autoSeed, watcher, logger);
    if (result.seeded === 0) return null;
    logger.info({ seeded: result.seeded }, 'Auto-seed pass completed');
    return result.paths[0];
  } catch (err) {
    logger.warn({ err }, 'Auto-seed pass failed');
    return null;
  }
}

/**
 * The effective steer (Decisions 221, 251(h)): a meta's own `_steer`, else
 * the service's `defaultSteer`. A blank (empty or whitespace) steer counts
 * as none. The architect and critic prompts, change detection and the
 * architect's record all use it (Decision 290).
 *
 * @module inputs/steer
 */

import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';

/** A steer with text, or undefined for none. */
function nonBlank(steer: string | undefined): string | undefined {
  return steer !== undefined && steer.trim().length > 0 ? steer : undefined;
}

/**
 * A meta's own steer: what every pre-0.21 architect ran with.
 *
 * @param meta - The meta.json content.
 * @returns Its `_steer`, or undefined when unset or blank.
 */
export function ownSteer(meta: MetaJson): string | undefined {
  return nonBlank(meta._steer);
}

/**
 * The steer the architect and critic run with.
 *
 * @param meta - The meta.json content.
 * @param config - The service config (for `defaultSteer`).
 * @returns The meta's own steer, else `defaultSteer`, else undefined.
 */
export function effectiveSteer(
  meta: MetaJson,
  config: Pick<ServiceConfig, 'defaultSteer'>,
): string | undefined {
  return ownSteer(meta) ?? nonBlank(config.defaultSteer);
}

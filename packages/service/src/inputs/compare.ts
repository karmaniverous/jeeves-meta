/**
 * Comparisons between recorded `_inputs` and current inputs.
 *
 * @module inputs/compare
 */

import type { ContentHashes } from '../schema/index.js';
import { EMPTY_HASH } from './hash.js';

/**
 * Whether any child or cross-ref changed since a record. A path missing on
 * either side hashes as empty, so an added, removed or deleted one counts
 * as a change (Decision 251(c)).
 *
 * @param recorded - The hashes a phase ran with.
 * @param current - The hashes now.
 * @returns True when any path's hash differs.
 */
export function contentChanged(
  recorded: ContentHashes,
  current: ContentHashes,
): boolean {
  const paths = new Set([...Object.keys(recorded), ...Object.keys(current)]);
  for (const path of paths) {
    if ((recorded[path] ?? EMPTY_HASH) !== (current[path] ?? EMPTY_HASH)) {
      return true;
    }
  }
  return false;
}

/**
 * The latest of some ISO times.
 *
 * @param times - ISO 8601 times; undefined entries are ignored.
 * @returns The latest as epoch milliseconds, or undefined when none.
 */
export function latestTime(
  ...times: Array<string | undefined>
): number | undefined {
  const ms = times
    .filter((t): t is string => t !== undefined)
    .map((t) => Date.parse(t))
    .filter((t) => !Number.isNaN(t));
  return ms.length === 0 ? undefined : Math.max(...ms);
}

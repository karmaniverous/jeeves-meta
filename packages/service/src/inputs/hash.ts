/**
 * Hashes recorded in `_inputs` (Decision 231): one per input, so change
 * detection can name which input changed.
 *
 * @module inputs/hash
 */

import { createHash } from 'node:crypto';

/**
 * The hash of an absent value: a missing or deleted child or cross-ref, a
 * meta with no `_content`, or no steer (Decision 251(c)). Any present value
 * hashes to something else, so a value appearing or disappearing is a change.
 */
export const EMPTY_HASH = '';

/**
 * Hash a text input.
 *
 * @param text - The text, or undefined when absent.
 * @returns Hex SHA-256 of the text, or {@link EMPTY_HASH} when absent.
 */
export function hashText(text: string | undefined): string {
  if (text === undefined) return EMPTY_HASH;
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Hash a `_crossRefs` declaration. Order and duplicates do not matter.
 *
 * @param refs - The declared cross-ref owner paths.
 * @returns The hash of the sorted, de-duplicated list, or {@link EMPTY_HASH}
 *   for none.
 */
export function hashCrossRefs(refs: readonly string[] | undefined): string {
  const unique = [...new Set(refs ?? [])].sort();
  return unique.length === 0 ? EMPTY_HASH : hashText(unique.join('\n'));
}

/**
 * Shared error utilities.
 *
 * @module errors
 */

import type { MetaError } from './schema/index.js';

/** An error that names the `_error.code` a phase failure records. */
export class CodedError extends Error {
  constructor(
    /** The `_error.code` to record. */
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CodedError';
  }
}

/**
 * Wrap an unknown caught value into a MetaError.
 *
 * @param step - Which synthesis step failed.
 * @param err - The caught error value.
 * @param code - Error classification code; default the error's own
 *   (a {@link CodedError}), else `FAILED`.
 * @returns A structured MetaError.
 */
export function toMetaError(
  step: MetaError['step'],
  err: unknown,
  code?: string,
): MetaError {
  return {
    step,
    code: code ?? (err instanceof CodedError ? err.code : 'FAILED'),
    message: err instanceof Error ? err.message : String(err),
  };
}

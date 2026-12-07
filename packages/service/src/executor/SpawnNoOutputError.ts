/**
 * Error thrown when a spawned session ends with no output file and no
 * assistant text (`_error.code` `NO_OUTPUT`; Decision 282(c)). Retried
 * normally; not an empty brief, so it does not count towards rejection.
 *
 * @module executor/SpawnNoOutputError
 */

import { CodedError } from '../errors.js';

/** A session that produced nothing to collect. */
export class SpawnNoOutputError extends CodedError {
  constructor() {
    super(
      'NO_OUTPUT',
      'Session ended with no output file and no assistant text',
    );
    this.name = 'SpawnNoOutputError';
  }
}

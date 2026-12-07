/**
 * The architect's empty-brief outcome (#232; Decisions 224, 234, 236,
 * 265(a)): an empty or whitespace brief fails the architect with
 * `EMPTY_BRIEF` and counts in `_emptyBrief`; once the count reaches
 * `emptyBriefRetries` the meta is rejected (`EMPTY_BRIEF_REJECTED`). Pure.
 *
 * @module orchestrator/emptyBrief
 */

import { EMPTY_BRIEF_REJECTED } from '../phaseState/index.js';
import { DEFAULT_EMPTY_BRIEF_RETRIES } from '../schema/config.js';
import type { MetaError, MetaJson } from '../schema/index.js';

/** The `_error.code` of an empty brief while the meta is retrying. */
export const EMPTY_BRIEF = 'EMPTY_BRIEF';

/** What an empty brief writes to `meta.json`. */
export interface EmptyBriefFailure {
  /** `EMPTY_BRIEF`, or `EMPTY_BRIEF_REJECTED` at the limit. */
  _error: MetaError;
  /** The consecutive count, with this brief's length and tokens. */
  _emptyBrief: NonNullable<MetaJson['_emptyBrief']>;
}

/**
 * Whether an architect brief is empty: nothing but whitespace.
 *
 * @param brief - The parsed brief.
 * @returns True when it is empty.
 */
export function isEmptyBrief(brief: string): boolean {
  return brief.trim() === '';
}

/**
 * The failure an empty brief records. The limit is read now, so changing
 * it later neither rejects nor lifts this meta (Decision 265(a)).
 *
 * @param meta - The meta as read before the attempt.
 * @param outputChars - The raw output's length.
 * @param tokens - The attempt's tokens, when the gateway reported them.
 * @param retries - `emptyBriefRetries` from the live config.
 * @returns The `_error` and `_emptyBrief` to persist.
 */
export function emptyBriefFailure(
  meta: MetaJson,
  outputChars: number,
  tokens: number | undefined,
  retries = DEFAULT_EMPTY_BRIEF_RETRIES,
): EmptyBriefFailure {
  const attempts = (meta._emptyBrief?.attempts ?? 0) + 1;
  const rejected = attempts >= retries;
  const tokenText = tokens === undefined ? 'unknown' : tokens.toString();
  const message =
    `Architect returned an empty brief (${outputChars.toString()} characters, ` +
    `${tokenText} tokens): ${attempts.toString()} of ${retries.toString()} ` +
    'consecutive empty briefs' +
    (rejected
      ? '; rejected until an architect input changes or a manual trigger'
      : '');
  return {
    _error: {
      step: 'architect',
      code: rejected ? EMPTY_BRIEF_REJECTED : EMPTY_BRIEF,
      message,
    },
    _emptyBrief: {
      attempts,
      outputChars,
      ...(tokens === undefined ? {} : { tokens }),
    },
  };
}

/**
 * The builder's decline (Decisions 229, 235, 239, 247, 255; 273(a) as
 * amended by 282(a)): when one is allowed and offered, and what a decline
 * writes. Persists through the lock-staged write.
 *
 * @module orchestrator/builderDecline
 */

import { CodedError } from '../errors.js';
import { hashText } from '../inputs/index.js';
import { builderSuccess, criticSuccess } from '../phaseState/index.js';
import type { MetaJson, PhaseState } from '../schema/index.js';

/** The `_error.code` of a decline that is not allowed. */
export const INVALID_DECLINE = 'INVALID_DECLINE';

/** A decline that is not allowed fails the builder. */
export class InvalidDeclineError extends CodedError {
  constructor(reason: string) {
    super(
      INVALID_DECLINE,
      `Builder declined (${reason || 'no reason'}), but a decline is allowed ` +
        'only when the brief is unchanged since the last build and _content exists',
    );
    this.name = 'InvalidDeclineError';
  }
}

/**
 * Whether the builder may decline: `_builder`'s hash equals the brief the
 * last build ran with, and `_content` exists (Decision 255). A meta with no
 * `builder.brief` (every pre-0.21 meta until its next build) cannot.
 *
 * @param meta - The meta as read before the build.
 * @returns True when a decline is allowed.
 */
export function declineAllowed(meta: MetaJson): boolean {
  return (
    !!meta._content &&
    meta._builder !== undefined &&
    hashText(meta._builder) === meta._inputs?.builder?.brief
  );
}

/**
 * Whether the builder prompt offers the decline: exactly when it is
 * allowed, and not after an `INVALID_DECLINE` (Decision 273(a)).
 *
 * @param meta - The meta as read before the build.
 * @returns True when the prompt offers it.
 */
export function offerDecline(meta: MetaJson): boolean {
  return declineAllowed(meta) && meta._error?.code !== INVALID_DECLINE;
}

/**
 * The phase state after a decline: builder and critic fresh, since the
 * critic has nothing new to review (Decision 235).
 *
 * @param ps - The phase state with the builder running.
 * @returns The new phase state.
 */
export function declinedPhaseState(ps: PhaseState): PhaseState {
  return criticSuccess(builderSuccess(ps));
}

/**
 * What a decline writes besides the phase state and its records: `_content`
 * and the builder's other outputs stay; `_generatedAt` is bumped and the
 * cycle counted (Decision 239). Nothing is archived.
 *
 * @param meta - The meta as read before the build.
 * @returns The updates to merge.
 */
export function declineUpdates(meta: MetaJson): Partial<MetaJson> {
  return {
    _generatedAt: new Date().toISOString(),
    _synthesisCount: (meta._synthesisCount ?? 0) + 1,
    _error: undefined,
  };
}

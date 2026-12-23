/**
 * Response schemas of the jeeves-meta API's synthesis and queue endpoints,
 * field for field as the 0.19.0 handlers send them (Decision 200). The
 * `synthesize`, `abort` and `preview` responses are unions of their shapes.
 * Pure.
 *
 * @module catalog/synthesisResponses
 */

import { z } from 'zod';

import { phaseNames, phaseStateSchema } from '../phases.js';
import { owedPhase, stalenessSchema, tokensSchema } from './responseParts.js';

/** `POST /synthesize` responses (202 queued; 200 skipped, two shapes). */
export const synthesizeResponseSchema = z.union([
  z.object({
    /** The meta is in the queue, or already running. */
    status: z.literal('queued'),
    /** The `.meta/` path. */
    path: z.string(),
    /**
     * The phase it runs first. `null` when that couldn't be worked out (a
     * malformed `meta.json`, the watcher unavailable) and is left to the
     * run, or when a running meta owes nothing more.
     */
    owedPhase: owedPhase(),
    /** How many queued metas run before it; 0 also when it is running. */
    queuePosition: z.number(),
    /** Whether it was queued or running before this request. */
    alreadyQueued: z.boolean(),
  }),
  z.object({
    /** The meta asked for is fully fresh, so nothing was queued. */
    status: z.literal('skipped'),
    /** The `.meta/` path. */
    path: z.string(),
    /** It owes no phase. */
    owedPhase: z.null(),
    /** A fixed value: no place in the queue was given. */
    queuePosition: z.literal(-1),
    /** A fixed value: whether an earlier request still waits isn't checked. */
    alreadyQueued: z.literal(false),
  }),
  z.object({
    /**
     * No path was given, and there is nothing for the scheduler to pick:
     * disabled and locked metas may still owe a phase.
     */
    status: z.literal('skipped'),
    /** The same, for a person to read. */
    message: z.string(),
  }),
]);

/** `POST /synthesize/abort` responses. */
export const abortResponseSchema = z.union([
  z.object({
    /** The running synthesis was told to stop. */
    status: z.literal('aborted'),
    /** The owner path of the meta it was running on, not the `.meta/` path. */
    path: z.string(),
    /** The phase it was in or, if none was running, the one due next. */
    phase: z.enum(phaseNames),
  }),
  z.object({
    /** Nothing was running. */
    status: z.literal('idle'),
  }),
]);

/** `GET /preview` detail for the meta that would run. */
const previewDetailSchema = z.object({
  /** The `.meta/` path. */
  path: z.string(),
  /** Time since its last synthesis or check. */
  staleness: stalenessSchema,
  /** Whether the architect runs, so that the builder gets a new brief. */
  architectWillRun: z.boolean(),
  /** `architectInvalidators` in words, or `not triggered`. */
  architectReason: z.string(),
  /** The files it would synthesize from. */
  scope: z.object({
    /** Files it synthesizes from, each child's `meta.json` included. */
    ownedFiles: z.number(),
    /** Metas directly below it in the ownership tree. */
    childMetas: z.number(),
    /**
     * Files changed since the last build started, or every file when it was
     * never built; at most `previewDeltaFilesCap` (default 50).
     */
    deltaFiles: z.array(
      z.object({
        /** The file's absolute path. */
        path: z.string(),
        /** Always `modified`, for a new file too. */
        action: z.literal('modified'),
      }),
    ),
    /** How many files changed, those left out of `deltaFiles` included. */
    deltaCount: z.number(),
    /** Whether `deltaFiles` leaves some out. */
    deltaFilesTruncated: z.boolean(),
  }),
  /**
   * What each phase is likely to use: its moving average, else its last
   * count, else 0. A phase that won't run is counted too.
   */
  estimatedTokens: tokensSchema,
  /**
   * The phase that would run first; `null` when all are fresh, or the meta
   * was rejected for empty briefs.
   */
  owedPhase: owedPhase(),
  /**
   * The scheduler's rank for the owed phase: 1 critic (first), 2 builder,
   * 3 architect. `null` when all phases are fresh; 3 for a meta rejected for
   * empty briefs, though it owes nothing.
   */
  priorityBand: z.number().nullable(),
  /** Each phase's status once the changes found here count. Not stored. */
  phaseState: phaseStateSchema,
  /** What changed among its inputs. */
  inputStatus: z.object({
    /** SHA-256 (hex) of the sorted paths of the files in scope. */
    structureHash: z.string(),
    /** The steer differs from what the architect last ran with. */
    steerChanged: z.boolean(),
    /**
     * The service's architect prompt differs from the one this meta last
     * used. For information: it makes nothing run.
     */
    architectChanged: z.boolean(),
    /** The same for the critic prompt. */
    criticChanged: z.boolean(),
    /** `_crossRefs` differs from what the architect last ran with. */
    crossRefsDeclChanged: z.boolean(),
    /**
     * A cross-referenced meta's `_content` changed since the last build or,
     * for a rejected meta, the last attempt.
     */
    crossRefContentChanged: z.boolean(),
    /** An own scope file changed since the last build or attempt. */
    scopeEdited: z.boolean(),
    /**
     * A child's `_content` changed since the last build or, for a rejected
     * meta, the last attempt.
     */
    childContentChanged: z.boolean(),
  }),
  /**
   * Why the architect runs, empty when it doesn't: `firstRun`,
   * `structureHash`, `steer`, `_crossRefs`, `architectEvery`,
   * `rejectionLifted`, `failedRetry` or `pending`.
   */
  architectInvalidators: z.array(z.string()),
});

/** `GET /preview` responses: the detail, or `{ message }` if none would run. */
export const previewResponseSchema = z.union([
  previewDetailSchema,
  z.object({
    /** The scheduler has nothing to pick. Sent only when no path was given. */
    message: z.string(),
  }),
]);

/** `GET /queue` response. */
export const queueResponseSchema = z.object({
  /** The running synthesis; `null` when there is none. */
  current: z
    .object({
      /** The owner path of the meta it runs on, not the `.meta/` path. */
      path: z.string(),
      /** The running phase or, if none is running, the one due next. */
      phase: z.enum(phaseNames),
      /**
       * When its latest phase started or, before the first one, when the
       * synthesis itself did (ISO 8601).
       */
      startedAt: z.string(),
    })
    .nullable(),
  /** Metas waiting to run, next first, however they were queued. */
  pending: z.array(
    z.object({
      /** The meta's path as it was queued, normally the `.meta/` path. */
      path: z.string(),
      /** The phase it runs first; `null` if none, or it can't be read. */
      owedPhase: owedPhase(),
      /** When it was queued (ISO 8601). */
      enqueuedAt: z.string(),
    }),
  ),
  /**
   * Every enabled, unlocked meta that owes a phase as stored, best first,
   * whether queued or not. Empty when the metas can't be listed. A fresh meta
   * whose inputs changed joins once the scheduler has scanned it.
   */
  automatic: z.array(
    z.object({
      /** The `.meta/` path. */
      path: z.string(),
      /** The phase it would run first. */
      owedPhase: z.enum(phaseNames),
      /** 1 critic (first), 2 builder, 3 architect. */
      priorityBand: z.number(),
      /**
       * Seconds since `_generatedAt` (365 days if missing), weighted by
       * depth and emphasis; `null` if too large for a number.
       */
      effectiveStaleness: z.number().nullable(),
    }),
  ),
});

/** `POST /queue/clear` response. */
export const queueClearResponseSchema = z.object({
  /** How many waiting metas were removed; the running one goes on. */
  cleared: z.number(),
});

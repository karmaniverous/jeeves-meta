/**
 * `metaHealthSchema` (Decision 204): the `health` object jeeves-meta's
 * `GET /status` sends, field for field as the 0.19.0 handler builds it, or
 * jeeves' degraded `{ error }` when the health check throws. Pure.
 *
 * @module catalog/health
 */

import { z } from 'zod';

import { phaseNames, phaseStatuses } from '../phases.js';

/** Counts of each phase status for one phase. */
const phaseCountsSchema = z.object(
  Object.fromEntries(phaseStatuses.map((s) => [s, z.number()])) as Record<
    (typeof phaseStatuses)[number],
    z.ZodNumber
  >,
);

/** Per-phase status counts across the corpus. */
const phaseStateSummarySchema = z.object(
  Object.fromEntries(phaseNames.map((p) => [p, phaseCountsSchema])) as Record<
    (typeof phaseNames)[number],
    typeof phaseCountsSchema
  >,
);

/** The full health object. */
const metaHealthDetailSchema = z.object({
  /** What the service is doing. */
  serviceState: z.enum([
    'starting',
    'idle',
    'synthesizing',
    'waiting',
    'stopping',
  ]),
  /** Path of the meta being synthesized, if any. */
  currentTarget: z.string().nullable(),
  /** Metas waiting to run, however they were queued. */
  queue: z.object({
    /** Number of metas waiting, the running one left out. */
    depth: z.number(),
    /** The waiting metas, next first. */
    items: z.array(
      z.object({
        /** The path of the meta. */
        path: z.string(),
        /** When it was queued (ISO 8601). */
        enqueuedAt: z.string(),
      }),
    ),
  }),
  /** Totals since start. */
  stats: z.object({
    /** Completed cycles: the critic succeeded, or the builder declined. */
    totalSyntheses: z.number(),
    /** Tokens of every phase that ran. */
    totalTokens: z.number(),
    /** Phases that failed, and runs that stopped on an unexpected error. */
    totalErrors: z.number(),
    /** How long the last completed cycle took; `null` until one completes. */
    lastCycleDurationMs: z.number().nullable(),
    /** When it completed (ISO 8601); `null` until one completes. */
    lastCycleAt: z.string().nullable(),
  }),
  /** Scheduler. */
  schedule: z.object({
    /** Cron expression. */
    expression: z.string(),
    /** Next run (ISO 8601), if scheduled. */
    nextAt: z.string().nullable(),
  }),
  /** Dependency checks. */
  dependencies: z.object({
    /** jeeves-watcher. */
    watcher: z.object({
      /** Base URL. */
      url: z.string(),
      /**
       * `indexing` while its initial scan runs, `error` when it answered
       * with a failure, `unreachable` when it didn't answer within 3 seconds.
       */
      status: z.enum(['ok', 'indexing', 'error', 'unreachable']),
      /** When it was checked (ISO 8601). */
      checkedAt: z.string(),
      /**
       * Whether the watcher's initial scan is running (#244); absent when
       * its status is `error` or `unreachable`.
       */
      indexing: z.boolean().optional(),
      /** Always `true`: whether the rules are registered is not checked. */
      rulesRegistered: z.boolean(),
    }),
    /** OpenClaw gateway. */
    gateway: z.object({
      /** Base URL. */
      url: z.string(),
      /**
       * `error` when it answered with a failure, `unreachable` when it
       * didn't answer within 3 seconds.
       */
      status: z.enum(['ok', 'error', 'unreachable']),
      /** When it was checked (ISO 8601). */
      checkedAt: z.string(),
    }),
  }),
  /**
   * How many metas have each status, by phase; all zero while starting or
   * when the watcher is unreachable.
   */
  phaseStateSummary: phaseStateSummarySchema,
  /** The phase the scheduler would run next, if any. */
  nextPhase: z
    .object({
      /** The `.meta/` path. */
      path: z.string(),
      /** The phase to run. */
      phase: z.enum(phaseNames),
      /** The scheduler's rank: 1 critic (first), 2 builder, 3 architect. */
      band: z.number(),
      /**
       * Seconds since the last synthesis (365 days for never), weighted by
       * depth and emphasis; `null` if too large for a number.
       */
      staleness: z.number().nullable(),
    })
    .nullable(),
  /** Corpus counts; `null` while starting or when the watcher is unreachable. */
  metaCounts: z
    .object({
      /** Every meta. */
      total: z.number(),
      /** Metas the scheduler may pick: all but the disabled. */
      enabled: z.number(),
      /** Metas the scheduler skips (`_disabled`). */
      disabled: z.number(),
      /** Metas with no `_generatedAt`. */
      neverSynthesized: z.number(),
      /** Metas last synthesized a second or more ago, or never. */
      stale: z.number(),
      /** Metas with an `_error`: their last run failed. */
      errors: z.number(),
      /** Metas with an active `.lock`. */
      locked: z.number(),
    })
    .nullable(),
});

/** `GET /status` `health`: the full object, or jeeves' degraded reply. */
export const metaHealthSchema = z.union([
  metaHealthDetailSchema,
  z.object({
    /** Says that the health check failed; the service logs why. */
    error: z.string(),
  }),
]);

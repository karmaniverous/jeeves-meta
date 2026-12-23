/**
 * Response schemas of the jeeves-meta API, field for field as the 0.19.0
 * handlers send them and as `wire-0.19.0.json` recorded them (Decision
 * 200): metas, seeding, unlocking and config. Those of synthesis and the
 * queue are in `synthesisResponses`. Bodies that carry `meta.json` content
 * are loose objects. Pure.
 *
 * @module catalog/responses
 */

import { z } from 'zod';

import { phaseStateSchema } from '../phases.js';
import {
  metaContentSchema,
  owedPhase,
  stalenessSchema,
  tokensSchema,
} from './responseParts.js';

/** `GET /metas` summary over the filtered metas. */
export const metaListSummarySchema = z.object({
  /** Metas that pass the filters; the counts below are of these. */
  total: z.number(),
  /** Metas whose `_generatedAt` is a second or more old, or missing. */
  stale: z.number(),
  /** Metas with an `_error`: their last run failed. */
  errors: z.number(),
  /** Metas with an active `.lock`. */
  locked: z.number(),
  /** Metas the scheduler skips (`_disabled`). */
  disabled: z.number(),
  /** Metas with no `_generatedAt`. */
  neverSynthesized: z.number(),
  /** Each phase's tokens, its last count in every meta added up. */
  tokens: tokensSchema,
  /**
   * `.meta/` path of the stalest meta, weighted by depth and emphasis;
   * `null` when no meta passes the filters.
   */
  stalestPath: z.string().nullable(),
  /** `.meta/` path of the meta with the latest `_generatedAt`, or `null`. */
  lastSynthesizedPath: z.string().nullable(),
  /** That `_generatedAt` (ISO 8601). */
  lastSynthesizedAt: z.string().nullable(),
});

/** A `GET /metas` item: the fields chosen by `fields` (default set shown). */
export const metasItemSchema = z.looseObject({
  /** The `.meta/` path. */
  path: z.string().optional(),
  /** `_depth` if set, else the depth in the ownership tree: 0 for a root. */
  depth: z.number().optional(),
  /** `_emphasis`: how strongly depth counts in scheduling. Default 1. */
  emphasis: z.number().optional(),
  /**
   * Seconds since `lastSynthesized`. A meta never synthesized reads as 365
   * days (31536000): tell it by a `null` `lastSynthesized`.
   */
  stalenessSeconds: z.number().nullable().optional(),
  /**
   * `_generatedAt` (ISO 8601): when it was last synthesized, or last checked
   * and found to need nothing. `null` when neither has happened.
   */
  lastSynthesized: z.string().nullable().optional(),
  /** Whether its last run failed (it has an `_error`). */
  hasError: z.boolean().optional(),
  /** The meta's `_error.code`, or `null` (Decision 234). */
  errorCode: z.string().nullable().optional(),
  /** Whether it has an active `.lock`. */
  locked: z.boolean().optional(),
  /** Whether the scheduler skips it (`_disabled`). */
  disabled: z.boolean().optional(),
  /** Tokens of the last successful architect run to report them, or `null`. */
  architectTokens: z.number().nullable().optional(),
  /** Tokens of the last successful builder run to report them, or `null`. */
  builderTokens: z.number().nullable().optional(),
  /** Tokens of the last successful critic run to report them, or `null`. */
  criticTokens: z.number().nullable().optional(),
  /** Each phase's status as stored, before failed phases are retried. */
  phaseState: phaseStateSchema.optional(),
  /**
   * The phase that would run next; `null` when all are fresh, or the meta
   * was rejected for empty briefs.
   */
  owedPhase: owedPhase().optional(),
});

/** `GET /metas` response. */
export const metasResponseSchema = z.object({
  /** Counts over the metas that pass the filters. */
  summary: metaListSummarySchema,
  /** Every meta that passes the filters. */
  metas: z.array(metasItemSchema),
});

/** A cross-reference's status in `GET /metas/:path`. */
const crossRefStatusSchema = z.union([
  z.object({
    /** The owner path, as `_crossRefs` gives it. */
    path: z.string(),
    /** The path has a readable `meta.json`. */
    status: z.literal('resolved'),
    /** Whether that meta has a `_content` to refer to yet. */
    hasContent: z.boolean(),
  }),
  z.object({
    /** The owner path, as `_crossRefs` gives it. */
    path: z.string(),
    /** The path has no readable `meta.json`. */
    status: z.literal('missing'),
  }),
]);

/** `GET /metas/:path` response. */
export const metaDetailResponseSchema = z.object({
  /** The `.meta/` path. */
  path: z.string(),
  /**
   * The `meta.json` content: the `fields` asked for, else all but the
   * prompts, `_content` and `_feedback`. Never `_inputs`.
   */
  meta: metaContentSchema,
  /** How many files and metas it covers. */
  scope: z.object({
    /** Files it synthesizes from, each child's `meta.json` included. */
    ownedFiles: z.number(),
    /** Metas directly below it in the ownership tree. */
    childMetas: z.number(),
    /** All files under the owner path, those of child metas included. */
    totalFiles: z.number(),
  }),
  /** Time since its last synthesis or check. */
  staleness: stalenessSchema,
  /**
   * Each phase's status as stored, before failed phases are retried. `null`,
   * as is `owedPhase`, when the metas' listing couldn't read this one.
   */
  phaseState: phaseStateSchema.nullable(),
  /**
   * The phase that would run next; `null` when all are fresh, or the meta
   * was rejected for empty briefs.
   */
  owedPhase: owedPhase(),
  /** Present when the meta declares cross-references. */
  crossRefs: z.array(crossRefStatusSchema).optional(),
  /** Projected archive snapshots, if `includeArchive` asks for any. */
  archive: z.array(metaContentSchema).optional(),
});

/** `PATCH /metas/:path` response. */
export const updateMetaResponseSchema = z.object({
  /** The `.meta/` path. */
  path: z.string(),
  /**
   * The `meta.json` content after the update, without the prompts,
   * `_content`, `_feedback`, `_inputs` and `_emptyBrief`.
   */
  meta: metaContentSchema,
});

/** `POST /seed` 201 response. */
export const seedResponseSchema = z.object({
  /** The `.meta/` directory was created. */
  status: z.literal('created'),
  /** The owner path, as sent. */
  path: z.string(),
  /** The new `.meta/` path. */
  metaDir: z.string(),
  /** The new meta's UUID, as in its `meta.json`. */
  _id: z.string(),
});

/** `POST /unlock` response. */
export const unlockResponseSchema = z.object({
  /** The `.lock` file was deleted. */
  status: z.literal('unlocked'),
  /** The path, as sent. */
  path: z.string(),
});

/** `POST /config/apply` response (Decision 203). */
export const configApplyResponseSchema = z.object({
  /** The config file was written. */
  applied: z.literal(true),
  /**
   * Whether a changed setting takes effect only after a restart: `port`,
   * `watcherUrl`, `gatewayUrl` or `gatewayApiKey`.
   */
  restartRequired: z.boolean(),
  /** Present when the running service couldn't take up the written config. */
  warning: z.string().optional(),
});

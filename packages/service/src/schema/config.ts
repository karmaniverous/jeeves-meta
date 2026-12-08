/**
 * Zod schema for jeeves-meta service configuration.
 *
 * The service config is a strict superset of the core (library-compatible) meta config.
 *
 * @module schema/config
 */

import {
  type MetaConfig,
  metaConfigSchema,
} from '@karmaniverous/jeeves-meta-core';
import { z } from 'zod';

export { type MetaConfig, metaConfigSchema };

/** Default `emptyBriefRetries` (Decision 234). */
export const DEFAULT_EMPTY_BRIEF_RETRIES = 3;

/**
 * Default Handlebars template strings for progress reporting. Single source of truth.
 * Links are empty when jeeves-server refuses `serverKey`, so each is guarded.
 */
export const DEFAULT_TEMPLATE_STRINGS = {
  phaseStart:
    ':gear: Started meta synthesis {{phase}} phase{{#if dirLink}} of <{{dirLink}}>{{/if}}',
  phaseEnd:
    ':white_check_mark: Completed meta synthesis {{phase}} phase ({{tokens}} tokens / {{seconds}}s){{#if declined}}: build declined{{#if reason}} ({{reason}}){{/if}}{{/if}}{{#if metaLink}} at <{{metaLink}}>{{/if}}',
  phaseError:
    ':x: Meta synthesis {{phase}} phase failed{{#if dirLink}} at <{{dirLink}}>{{/if}}\n   Error: {{error}}',
} as const;

/** Zod schema for logging configuration. */
const loggingSchema = z.object({
  /** Log level. */
  level: z.string().default('info'),

  /** Optional file path for log output. */
  file: z.string().optional(),
});

/** Zod schema for a single auto-seed policy rule. */
const autoSeedRuleSchema = z.object({
  /** Glob pattern matched against watcher walk results. */
  match: z.string(),
  /** Optional steering prompt for seeded metas. */
  steer: z.string().optional(),
  /** Optional cross-references for seeded metas. */
  crossRefs: z.array(z.string()).optional(),
  /** Walk up this many extra parent levels from the matched file's directory. Default 0. */
  parentDepth: z.number().int().min(0).optional(),
});

/** Inferred type for an auto-seed rule. */
export type AutoSeedRule = z.infer<typeof autoSeedRuleSchema>;

/** Zod schema for jeeves-meta service configuration (superset of MetaConfig). */
export const serviceConfigSchema = metaConfigSchema.extend({
  /** HTTP port for the service (default: 1938). */
  port: z.number().int().min(1).max(65535).default(1938),

  /** Cron schedule for synthesis cycles (default: hourly; Decision 226). */
  schedule: z.string().default('0 * * * *'),

  /** Messaging channel name (e.g. 'slack'). Legacy: also used as target if reportTarget is unset. */
  reportChannel: z.string().optional(),

  /** Channel/user ID to send progress messages to. */
  reportTarget: z.string().optional(),

  /**
   * URL of the local jeeves-server instance, used by the ProgressReporter
   * to resolve filesystem paths to browse links via the resolve-path API.
   * Default: http://127.0.0.1:1934
   */
  serverUrl: z.string().default('http://127.0.0.1:1934'),

  /**
   * jeeves-server machine key seed (a `keys` entry in jeeves-server config).
   * The seed is never sent: the resolve-path API receives only the key
   * derived from it, as the `k` parameter. Required from jeeves-server 3.15.0.
   * Supports `${ENV}` substitution. Redacted in `GET /config`.
   */
  serverKey: z.string().optional(),

  /**
   * Handlebars templates for progress reporting messages.
   * Each template receives a standard set of data keys (dirLink, metaLink,
   * phase, tokens, seconds, error).
   */
  templates: z
    .object({
      phaseStart: z.string().default(DEFAULT_TEMPLATE_STRINGS.phaseStart),
      phaseEnd: z.string().default(DEFAULT_TEMPLATE_STRINGS.phaseEnd),
      phaseError: z.string().default(DEFAULT_TEMPLATE_STRINGS.phaseError),
    })
    .default(() => ({ ...DEFAULT_TEMPLATE_STRINGS })),

  /** Interval in ms for periodic watcher health check. 0 = disabled. Default: 60000. */
  watcherHealthIntervalMs: z.number().int().min(0).default(60_000),

  /** Logging configuration. */
  logging: loggingSchema.default(() => loggingSchema.parse({})),

  /** Max number of all-fresh candidates to scan per tick in Tier 2 invalidation. */
  tier2ScanLimit: z.number().int().min(1).default(50),

  /**
   * Auto-seed policy: declarative rules for auto-creating .meta/ directories.
   * Rules are evaluated in order; last match wins for steer/crossRefs.
   */
  autoSeed: z.array(autoSeedRuleSchema).optional().default([]),

  /** Optional workspace directory for synthesis staging files. Defaults to `os.tmpdir() + '/jeeves-meta'`. */
  workspaceDir: z.string().optional(),

  /** Max retries when staging file not yet visible after session completion. Default: 10. */
  stagingRetries: z.number().int().min(0).default(10),

  /** Delay between staging file retries in ms. Default: 250. */
  stagingRetryDelayMs: z.number().int().min(0).default(250),

  /** Maximum number of delta files returned in /preview response. Default: 50. */
  previewDeltaFilesCap: z.number().int().min(1).default(50),

  /**
   * Steering prompt for every meta without a `_steer` of its own (#214;
   * Decisions 221, 232). Optional and hot-reloadable. Changing it re-runs
   * the architect of each meta it applies to, one meta per tick.
   */
  defaultSteer: z.string().optional(),

  /**
   * Consecutive empty architect briefs after which a meta is rejected
   * (#232; Decisions 224, 234). Hot-reloadable; read when an empty brief is
   * recorded, so a change neither rejects nor lifts existing rejections.
   */
  emptyBriefRetries: z
    .number()
    .int()
    .min(1)
    .default(DEFAULT_EMPTY_BRIEF_RETRIES),
});

/** Inferred type for service configuration. */
export type ServiceConfig = z.infer<typeof serviceConfigSchema>;

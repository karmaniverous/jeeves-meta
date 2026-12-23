/**
 * Shared HTTP response contracts between service and plugin.
 *
 * These types define the shape of responses from the jeeves-meta service
 * HTTP API, consumed by both the service route handlers and the OpenClaw
 * plugin client.
 *
 */

import type { PhaseName, PhaseStatus } from './phases.js';

/** Summary statistics from GET /metas. */
export interface MetaListSummary {
  /** Metas that pass the filters; the counts below are of these. */
  total: number;
  /** Metas whose `_generatedAt` is a second or more old, or missing. */
  stale: number;
  /** Metas with an `_error`: their last run failed. */
  errors: number;
  /** Metas with an active `.lock`. */
  locked: number;
  /** Metas the scheduler skips (`_disabled`). */
  disabled: number;
  /** Metas with no `_generatedAt`. */
  neverSynthesized: number;
  /** Each phase's tokens, its last count in every meta added up. */
  tokens: {
    /** Tokens of the architect, which writes the brief. */
    architect: number;
    /** Tokens of the builder, which writes the content. */
    builder: number;
    /** Tokens of the critic, which reviews the content. */
    critic: number;
  };
  /**
   * `.meta/` path of the stalest meta, weighted by depth and emphasis;
   * `null` when no meta passes the filters.
   */
  stalestPath: string | null;
  /** `.meta/` path of the meta with the latest `_generatedAt`, or `null`. */
  lastSynthesizedPath: string | null;
  /** That `_generatedAt` (ISO 8601). */
  lastSynthesizedAt: string | null;
}

/** Per-meta item in the GET /metas response (projected). */
export interface MetasItem {
  /**
   * Seconds since `_generatedAt`: the last synthesis, or the last check that
   * found nothing to do. A meta never synthesized reads as 365 days
   * (31536000): tell it by a `null` `lastSynthesized`.
   */
  stalenessSeconds: number | null;
  [key: string]: unknown;
}

/** GET /metas response envelope. */
export interface MetasResponse {
  /** Counts over the metas that pass the filters. */
  summary: MetaListSummary;
  /** Every meta that passes the filters. */
  metas: MetasItem[];
}

/** Dependency health in GET /status response. */
export interface DepHealth {
  /** Base URL of the dependency. */
  url: string;
  /**
   * `ok`, `error` when it answered with a failure, `unreachable` when it
   * didn't answer within 3 seconds, or the watcher's `indexing`.
   */
  status: string;
  /** When it was checked (ISO 8601). */
  checkedAt: string | null;
}

/** Watcher dependency health (extends DepHealth). */
export interface WatcherDepHealth extends DepHealth {
  /** Always `true` in a reply: whether the rules are registered is not checked. */
  rulesRegistered?: boolean;
  /**
   * Whether the watcher's initial scan is running; absent when its status is
   * `error` or `unreachable`.
   */
  indexing?: boolean;
}

/** Gateway dependency health. */
export type GatewayDepHealth = DepHealth;

/** Service lifecycle state. */
export type ServiceState =
  'starting' | 'idle' | 'synthesizing' | 'waiting' | 'stopping';

/** Phase state summary: per-phase counts of each status. */
export type PhaseStateSummary = Record<PhaseName, Record<PhaseStatus, number>>;

/** Next phase candidate from the scheduler. */
export interface NextPhaseCandidate {
  /** The `.meta/` path. */
  path: string;
  /** The phase to run. */
  phase: PhaseName;
  /** The scheduler's rank: 1 critic (first), 2 builder, 3 architect. */
  band: number;
  /**
   * Seconds since `_generatedAt` (365 days if missing), weighted by depth
   * and emphasis; `null` if too large for a number.
   */
  staleness: number | null;
}

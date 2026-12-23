/**
 * Unified meta listing: scan, dedup, enrich.
 *
 * Single source of truth for all consumers that need a list of metas
 * with enriched metadata. Replaces duplicated scan+dedup logic in
 * plugin tools, CLI, and prompt injection.
 *
 * @module discovery/listMetas
 */

import type { MetaListSummary } from '@karmaniverous/jeeves-meta-core';

import type { WatcherClient } from '../interfaces/index.js';
import { isLocked } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import { readMetaJson } from '../readMetaJson.js';
import { MAX_STALENESS_SECONDS } from '../scheduling/staleness.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';
import { computeSummary } from './computeSummary.js';
import { discoverMetas } from './discoverMetas.js';
import { buildOwnershipTree } from './ownershipTree.js';
import type { MetaNode, OwnershipTree } from './types.js';

/** Enriched meta entry returned by listMetas(). */
export interface MetaEntry {
  /** Normalized .meta/ directory path. */
  path: string;
  /** `_depth` if set, else the tree depth (0 = root, higher = deeper). */
  depth: number;
  /** Scheduling emphasis multiplier. */
  emphasis: number;
  /** Seconds since `lastSynthesized`, or 365 days if it is null. */
  stalenessSeconds: number;
  /** `_generatedAt`: the last synthesis or check that found nothing to do. */
  lastSynthesized: string | null;
  /** Whether the last synthesis had an error. */
  hasError: boolean;
  /** Whether this meta is currently locked. */
  locked: boolean;
  /** Whether this meta is disabled (skipped during staleness scheduling). */
  disabled: boolean;
  /** Tokens of the last successful architect run that reported them, or null. */
  architectTokens: number | null;
  /** Tokens of the last successful builder run that reported them, or null. */
  builderTokens: number | null;
  /** Tokens of the last successful critic run that reported them, or null. */
  criticTokens: number | null;
  /** Number of direct children in the ownership tree. */
  children: number;
  /** The underlying MetaNode from the ownership tree. */
  node: MetaNode;
  /** The parsed meta.json content. */
  meta: MetaJson;
}

// Re-export for consumers that import from this module.
export type { MetaListSummary };

/** Full result from listMetas(). */
export interface MetaListResult {
  summary: MetaListSummary;
  entries: MetaEntry[];
  tree: OwnershipTree;
}

/**
 * Discover, deduplicate, and enrich all metas.
 *
 * This is the single consolidated function that replaces all duplicated
 * scan+dedup+enrich logic across the codebase. All enrichment comes from
 * reading meta.json on disk (the canonical source).
 *
 * Staleness is measured against one clock reading for the whole scan, so
 * metas with the same `_generatedAt` tie exactly (#264).
 *
 * @param config - Validated synthesis config.
 * @param watcher - Watcher HTTP client for discovery.
 * @param now - The clock reading (epoch ms); defaults to the scan's start.
 * @returns Enriched meta list with summary statistics and ownership tree.
 */
export async function listMetas(
  config: MetaConfig,
  watcher: WatcherClient,
  now: number = Date.now(),
): Promise<MetaListResult> {
  // Step 1: Discover deduplicated meta paths via watcher walk
  const metaPaths = await discoverMetas(watcher);

  // Step 2: Build ownership tree
  const tree = buildOwnershipTree(metaPaths);

  // Step 3: Read and enrich each meta from disk
  const entries: MetaEntry[] = [];

  for (const node of tree.nodes.values()) {
    let meta: MetaJson;
    try {
      meta = await readMetaJson(node.metaPath);
    } catch {
      // Skip unreadable metas
      continue;
    }

    const depth = meta._depth ?? node.treeDepth;
    const emphasis = meta._emphasis ?? 1;
    const hasError = Boolean(meta._error);
    const locked = isLocked(normalizePath(node.metaPath));
    const disabled = meta._disabled === true;
    const neverSynth = !meta._generatedAt;

    // Compute staleness
    let stalenessSeconds: number;
    if (neverSynth) {
      stalenessSeconds = MAX_STALENESS_SECONDS;
    } else {
      const genAt = new Date(meta._generatedAt!).getTime();
      stalenessSeconds = Math.max(0, Math.floor((now - genAt) / 1000));
    }

    // Tokens
    const archTokens = meta._architectTokens ?? 0;
    const buildTokens = meta._builderTokens ?? 0;
    const critTokens = meta._criticTokens ?? 0;

    entries.push({
      path: node.metaPath,
      depth,
      emphasis,
      stalenessSeconds,
      lastSynthesized: meta._generatedAt ?? null,
      hasError,
      locked,
      disabled,
      architectTokens: archTokens > 0 ? archTokens : null,
      builderTokens: buildTokens > 0 ? buildTokens : null,
      criticTokens: critTokens > 0 ? critTokens : null,
      children: node.children.length,
      node,
      meta,
    });
  }

  return {
    summary: computeSummary(entries, config.depthWeight),
    entries,
    tree,
  };
}

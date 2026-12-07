/**
 * Which children and cross-refs are new to a build, and from when its
 * changed files count (Decisions 245(3), 260, 271, 276, 282(h)).
 *
 * @module orchestrator/relatedDelta
 */

import { EMPTY_HASH } from '../inputs/hash.js';
import { hashText, isBuilt, type RelatedMeta } from '../inputs/index.js';
import type { ContentHashes, MetaJson } from '../schema/index.js';

/**
 * When a meta's changed (delta) files count from: its builder's last start,
 * else its `_generatedAt` (a pre-0.21 meta). A meta never built has no
 * start: every scope file is new.
 *
 * @param meta - The meta.json content.
 * @returns The ISO time, or undefined for "every file".
 */
export function deltaSince(meta: MetaJson): string | undefined {
  if (!isBuilt(meta)) return undefined;
  return meta._inputs?.builder?.startedAt ?? meta._generatedAt;
}

/**
 * Decide which related metas are new to the next build.
 *
 * - A meta never built treats every child and cross-ref as new.
 * - A meta with a builder record treats one as new when its `_content`
 *   hash differs from what the last build saw.
 * - A meta built before 0.21 (no record) compares `_generatedAt` with the
 *   previous build's time, which the caller supplies; with no time, every
 *   one is new.
 *
 * @param meta - The meta.json content.
 * @param kind - Which record map to compare with.
 * @param previousBuildAt - The previous build's time (pre-0.21 fallback).
 * @returns A predicate: whether a related meta is new.
 */
export function newToBuild(
  meta: MetaJson,
  kind: 'childContent' | 'crossRefContent',
  previousBuildAt: string | undefined,
): (related: RelatedMeta) => boolean {
  if (!isBuilt(meta)) return () => true;
  const recorded: ContentHashes | undefined = meta._inputs?.builder?.[kind];
  if (recorded) {
    return (r) => hashText(r.content) !== (recorded[r.path] ?? EMPTY_HASH);
  }
  if (previousBuildAt === undefined) return () => true;
  const since = Date.parse(previousBuildAt);
  return (r) =>
    r.generatedAt === undefined || Date.parse(r.generatedAt) > since;
}

/**
 * Build the MetaContext for a synthesis cycle.
 *
 * Computes shared inputs once: scope files, delta files, child meta outputs,
 * previous content/feedback, steer, and archive paths.
 *
 * @module orchestrator/contextPackage
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { listArchiveFiles } from '../archive/index.js';
import {
  getAncestorMeta,
  getDeltaFiles,
  getScopeFiles,
  type MetaNode,
} from '../discovery/index.js';
import {
  effectiveSteer,
  readRelatedMetas,
  type RelatedMetas,
} from '../inputs/index.js';
import type { MetaContext, WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import type { MetaJson } from '../schema/index.js';
import { deltaSince, newToBuild } from './relatedDelta.js';

/**
 * Condense a file list into glob-like summaries.
 * Groups by directory + extension pattern.
 *
 * @param files - Array of file paths.
 * @param maxIndividual - Show individual files up to this count.
 * @returns Condensed summary string.
 */
export function condenseScopeFiles(
  files: string[],
  maxIndividual: number = 30,
): string {
  if (files.length <= maxIndividual) return files.join('\n');

  // Group by dir + extension
  const groups = new Map<string, number>();
  for (const f of files) {
    const dir = f.substring(0, f.lastIndexOf('/') + 1) || './';
    const ext = f.includes('.') ? f.substring(f.lastIndexOf('.')) : '(no ext)';
    const key = dir + '*' + ext;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }

  // Sort by count descending
  const sorted = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  return sorted
    .map(([pattern, count]) => pattern + ' (' + count.toString() + ' files)')
    .join('\n');
}

/** Options for {@link buildContextPackage}. */
export interface ContextOptions {
  /** The children and cross-refs, when the caller already read them. */
  related?: RelatedMetas;
  /**
   * The previous build's time, for a meta built before 0.21 with no
   * builder record (Decision 276): until the sequence runner, the meta's
   * `_generatedAt` as read before the phase runs.
   */
  previousBuildAt?: string;
  /**
   * The service's `defaultSteer`: the prompts take the effective steer, the
   * meta's own `_steer`, else this (Decisions 221, 290).
   */
  defaultSteer?: string;
}

/**
 * Build the context package for a synthesis cycle.
 *
 * @param node - The meta node being synthesized.
 * @param meta - Current meta.json content.
 * @param watcher - WatcherClient for scope enumeration.
 * @param logger - Optional logger.
 * @param options - Pre-read related metas and the previous build's time.
 * @returns The computed context package.
 */
export async function buildContextPackage(
  node: MetaNode,
  meta: MetaJson,
  watcher: WatcherClient,
  logger?: MinimalLogger,
  options: ContextOptions = {},
): Promise<MetaContext> {
  // Scope and delta files via watcher walk. Delta files count from the
  // builder's last start (Decision 271); a meta never built sees all.
  const scopeStart = Date.now();
  const { scopeFiles } = await getScopeFiles(node, watcher, logger);
  const deltaFiles = getDeltaFiles(deltaSince(meta), scopeFiles);
  logger?.debug(
    {
      scopeFiles: scopeFiles.length,
      deltaFiles: deltaFiles.length,
      durationMs: Date.now() - scopeStart,
    },
    'scope and delta files computed',
  );

  const related = options.related ?? (await readRelatedMetas(meta, node));

  // Child outputs, delta-aware (#169): full _content for a child new to
  // this build, null for one already folded into the previous _content,
  // undefined for one not yet synthesized.
  const childIsNew = newToBuild(meta, 'childContent', options.previousBuildAt);
  const childMetas: Record<string, unknown> = {};
  for (const child of related.children) {
    childMetas[child.path] =
      child.content === undefined || childIsNew(child) ? child.content : null;
  }
  logger?.debug(
    {
      totalChildren: related.children.length,
      deltaChildren: Object.values(childMetas).filter((c) => c !== null).length,
    },
    'child metas filtered by delta',
  );

  // Cross-referenced outputs, always in full; the new ones are named.
  const crossRefIsNew = newToBuild(
    meta,
    'crossRefContent',
    options.previousBuildAt,
  );
  const crossRefMetas: Record<string, unknown> = {};
  for (const ref of related.crossRefs) {
    crossRefMetas[ref.path] = ref.content ?? null;
  }
  const newCrossRefs = related.crossRefs
    .filter((r) => crossRefIsNew(r))
    .map((r) => r.path);

  // Archive paths
  const archives = listArchiveFiles(node.metaPath);

  // Nearest ancestor _builder output
  let ancestorBuilder: string | undefined;
  const ancestor = getAncestorMeta(node);
  if (ancestor) {
    try {
      const raw = await readFile(join(ancestor.metaPath, 'meta.json'), 'utf8');
      const ancestorMeta = JSON.parse(raw) as MetaJson;
      if (ancestorMeta._builder) {
        ancestorBuilder = ancestorMeta._builder;
      }
    } catch {
      // Ancestor meta.json unreadable — skip
    }
  }

  return {
    path: node.metaPath,
    scopeFiles,
    deltaFiles,
    childMetas,
    crossRefMetas,
    newCrossRefs,
    previousContent: meta._content ?? null,
    previousFeedback: meta._feedback ?? null,
    steer: effectiveSteer(meta, options) ?? null,
    previousState: meta._state ?? null,
    archives,
    ancestorBuilder,
  };
}

/**
 * Read what change detection compares for a meta's children and cross-refs:
 * each one's `_content` and when it last changed (I/O).
 *
 * @module inputs/related
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readLatestArchive } from '../archive/index.js';
import type { MetaNode } from '../discovery/types.js';
import type { MetaJson } from '../schema/index.js';

/** One child or cross-ref, as change detection sees it. */
export interface RelatedMeta {
  /** Its owner path (the key in `_inputs`). */
  path: string;
  /** Its `_content`; undefined when missing, deleted or unreadable. */
  content: string | undefined;
  /**
   * When its `_content` last changed: its latest archive's `_archivedAt`,
   * else its `_generatedAt` (Decision 284(a)). Read only on request
   * ({@link ReadRelatedOptions}); undefined otherwise or when unknown.
   */
  changedAt: string | undefined;
  /** Its `_generatedAt`. Undefined when unknown. */
  generatedAt?: string;
}

/** A meta's children and cross-refs. */
export interface RelatedMetas {
  children: RelatedMeta[];
  crossRefs: RelatedMeta[];
}

/**
 * The owner paths a meta's `_crossRefs` names, de-duplicated, without the
 * meta itself.
 *
 * @param meta - The meta.json content.
 * @param node - The meta's node.
 * @returns The cross-ref owner paths, in declaration order.
 */
export function crossRefOwnerPaths(meta: MetaJson, node: MetaNode): string[] {
  const self = new Set([node.ownerPath, node.metaPath]);
  return [...new Set(meta._crossRefs ?? [])].filter((p) => !self.has(p));
}

/** Read a meta.json, or undefined when it is missing or unreadable. */
async function readMeta(metaPath: string): Promise<MetaJson | undefined> {
  try {
    return JSON.parse(
      await readFile(join(metaPath, 'meta.json'), 'utf8'),
    ) as MetaJson;
  } catch {
    return undefined;
  }
}

/** Options for {@link readRelatedMetas}. */
export interface ReadRelatedOptions {
  /**
   * Date each related meta by its latest archive (`changedAt`). Only a
   * pre-0.21 builder baseline needs it, so the archive is read only then.
   */
  changedAt?: boolean;
}

/** Read one related meta by its owner and `.meta` paths. */
async function readRelatedMeta(
  ownerPath: string,
  metaPath: string,
  withChangedAt: boolean,
): Promise<RelatedMeta> {
  const meta = await readMeta(metaPath);
  if (!meta) {
    return {
      path: ownerPath,
      content: undefined,
      changedAt: undefined,
      generatedAt: undefined,
    };
  }
  return {
    path: ownerPath,
    content: meta._content,
    changedAt: withChangedAt
      ? ((await latestArchivedAt(metaPath)) ?? meta._generatedAt)
      : undefined,
    generatedAt: meta._generatedAt,
  };
}

/** The latest archive's `_archivedAt`, or undefined if none is readable. */
async function latestArchivedAt(metaPath: string): Promise<string | undefined> {
  try {
    return (await readLatestArchive(metaPath))?._archivedAt;
  } catch {
    return undefined;
  }
}

/**
 * Read a meta's children and cross-refs.
 *
 * @param meta - The meta.json content.
 * @param node - The meta's node (its children come from the tree).
 * @param options - Whether to read each one's change time.
 * @returns Each child's and cross-ref's content (and change time).
 */
export async function readRelatedMetas(
  meta: MetaJson,
  node: MetaNode,
  options: ReadRelatedOptions = {},
): Promise<RelatedMetas> {
  const withChangedAt = options.changedAt ?? false;
  const [children, crossRefs] = await Promise.all([
    Promise.all(
      node.children.map((c) =>
        readRelatedMeta(c.ownerPath, c.metaPath, withChangedAt),
      ),
    ),
    Promise.all(
      crossRefOwnerPaths(meta, node).map((p) =>
        readRelatedMeta(p, join(p, '.meta'), withChangedAt),
      ),
    ),
  ]);
  return { children, crossRefs };
}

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
   * else its `_generatedAt` (Decision 284(a)). Undefined when unknown.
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

/** Read one related meta by its owner and `.meta` paths. */
async function readRelatedMeta(
  ownerPath: string,
  metaPath: string,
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
  let archivedAt: string | undefined;
  try {
    archivedAt = (await readLatestArchive(metaPath))?._archivedAt;
  } catch {
    archivedAt = undefined;
  }
  return {
    path: ownerPath,
    content: meta._content,
    changedAt: archivedAt ?? meta._generatedAt,
    generatedAt: meta._generatedAt,
  };
}

/**
 * Read a meta's children and cross-refs.
 *
 * @param meta - The meta.json content.
 * @param node - The meta's node (its children come from the tree).
 * @returns Each child's and cross-ref's content and change time.
 */
export async function readRelatedMetas(
  meta: MetaJson,
  node: MetaNode,
): Promise<RelatedMetas> {
  const [children, crossRefs] = await Promise.all([
    Promise.all(
      node.children.map((c) => readRelatedMeta(c.ownerPath, c.metaPath)),
    ),
    Promise.all(
      crossRefOwnerPaths(meta, node).map((p) =>
        readRelatedMeta(p, join(p, '.meta')),
      ),
    ),
  ]);
  return { children, crossRefs };
}

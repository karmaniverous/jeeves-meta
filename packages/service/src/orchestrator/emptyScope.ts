/**
 * Empty-scope guard (§3.9, #177): detect metas with nothing to synthesize
 * and mark them fresh without spending tokens.
 *
 * @module orchestrator/emptyScope
 */

import type { MetaNode } from '../discovery/types.js';
import type { MinimalLogger } from '../logger/index.js';
import { freshPhaseState } from '../phaseState/index.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';
import { persistPhaseState } from './runPhase.js';

/**
 * Check whether a meta has an empty scope: no source files, no children
 * and no cross-refs. A meta whose scope has become empty is settled even
 * when it has `_content`, which is kept (Decision 265(c)).
 */
export function isEmptyScope(
  scopeFiles: string[],
  node: MetaNode,
  meta: MetaJson,
): boolean {
  return (
    scopeFiles.length === 0 &&
    node.children.length === 0 &&
    (!meta._crossRefs || meta._crossRefs.length === 0)
  );
}

/**
 * Handle an empty-scope meta: set all phases fresh, bump _generatedAt, and
 * keep `_content` and everything else. Prevents perpetual staleness
 * without wasting tokens on synthesis.
 */
export async function handleEmptyScope(
  node: MetaNode,
  currentMeta: MetaJson,
  config: MetaConfig,
  structureHash: string,
  logger?: MinimalLogger,
): Promise<void> {
  await persistPhaseState(
    {
      metaPath: node.metaPath,
      current: currentMeta,
      config,
      structureHash,
      caller: 'emptyScope',
      logger,
    },
    freshPhaseState(),
    { _generatedAt: new Date().toISOString() },
  );
  logger?.info(
    { path: node.ownerPath },
    'Empty scope: set all phases fresh, bumped _generatedAt',
  );
}

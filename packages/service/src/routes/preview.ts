/**
 * GET /preview: the forecast (Decision 253). Change detection, then the
 * owed-phase rule, persisting nothing; missing baselines are computed in
 * memory (Decision 269). Without a path it runs the selection function as
 * a dry run, bounded before the request timeout (Decision 259).
 *
 * @module routes/preview
 */

import { capArg, MetaNotFound, MetaWatcherUnavailable } from '../api/errors.js';
import type { MetaHandlers } from '../api/handlerTypes.js';
import { SELECTION_BUDGET_MS } from '../constants.js';
import { findNode, getDeltaFiles } from '../discovery/index.js';
import type { MetaNode } from '../discovery/types.js';
import { normalizePath } from '../normalizePath.js';
import { deltaSince } from '../orchestrator/relatedDelta.js';
import { derivePhaseState, getPriorityBand } from '../phaseState/index.js';
import { inputStatusOf } from '../phaseState/inputStatus.js';
import { inspectMeta } from '../scheduler/inspect.js';
import { selectNext } from '../scheduler/selectNext.js';
import { computeStalenessScore } from '../scheduling/index.js';
import type { RouteDeps } from './index.js';

/** Architect invalidators and the wording `architectReason` uses. */
const REASONS: ReadonlyArray<readonly [string, string]> = [
  ['firstRun', 'no cached builder (first run)'],
  ['structureHash', 'structure changed'],
  ['steer', 'steer changed'],
  ['_crossRefs', 'cross-refs changed'],
  ['architectEvery', 'periodic refresh'],
  ['rejectionLifted', 'rejection lifted'],
  ['failedRetry', 'retrying a failed architect'],
  ['pending', 'invalidated earlier, not yet run'],
];

/**
 * The forecast for one meta.
 *
 * @param node - The meta's node.
 * @param deps - Route dependencies.
 * @returns The preview body.
 */
async function forecast(node: MetaNode, deps: RouteDeps) {
  const { config } = deps;
  const { current, meta, scopeFiles, detection, rule } = await inspectMeta(
    node,
    deps,
  );
  const architectInvalidators: string[] = [
    ...detection.architectChanges,
    ...rule.reasons,
  ];
  // An owed architect with no architect input changed is a lifted
  // rejection (an edit, a child or cross-ref change: builder inputs,
  // Decision 277), the rule's retry of a failed architect, or one saved
  // pending by an earlier change (Tier 2, a manual trigger).
  if (rule.owedPhase === 'architect' && architectInvalidators.length === 0) {
    architectInvalidators.push(
      detection.lifted
        ? 'rejectionLifted'
        : derivePhaseState(current).architect === 'failed'
          ? 'failedRetry'
          : 'pending',
    );
  }
  // Counted from the builder's last start (Decision 271), baseline included.
  const deltaFiles = getDeltaFiles(deltaSince(meta), scopeFiles);
  const stalenessSeconds = current._generatedAt
    ? Math.round((Date.now() - new Date(current._generatedAt).getTime()) / 1000)
    : null;
  const stalenessScore = computeStalenessScore(
    stalenessSeconds,
    current._depth ?? 0,
    current._emphasis ?? 1,
    config.depthWeight,
  );
  const cap = config.previewDeltaFilesCap;

  return {
    path: node.metaPath,
    staleness: {
      seconds: stalenessSeconds,
      score: Math.round(stalenessScore * 100) / 100,
    },
    // Every owed architect now has a reason (above).
    architectWillRun: architectInvalidators.length > 0,
    architectReason:
      REASONS.filter(([key]) => architectInvalidators.includes(key))
        .map(([, text]) => text)
        .join(', ') || 'not triggered',
    scope: {
      ownedFiles: scopeFiles.length,
      childMetas: node.children.length,
      deltaFiles: deltaFiles
        .slice(0, cap)
        .map((f) => ({ path: f, action: 'modified' as const })),
      deltaCount: deltaFiles.length,
      deltaFilesTruncated: deltaFiles.length > cap,
    },
    estimatedTokens: {
      architect: current._architectTokensAvg ?? current._architectTokens ?? 0,
      builder: current._builderTokensAvg ?? current._builderTokens ?? 0,
      critic: current._criticTokensAvg ?? current._criticTokens ?? 0,
    },
    owedPhase: rule.owedPhase,
    priorityBand: getPriorityBand(rule.phaseState),
    phaseState: rule.phaseState,
    inputStatus: inputStatusOf(current, detection),
    architectInvalidators,
  };
}

/**
 * The `preview` handler.
 *
 * @param deps - Route dependencies.
 * @returns The handler.
 */
export function createPreviewHandlers(
  deps: RouteDeps,
): Pick<MetaHandlers, 'preview'> {
  return {
    preview: async ({ query }) => {
      // The time bound counts from the request's start (Decision 259).
      const deadline = Date.now() + SELECTION_BUDGET_MS;
      const { config, watcher, cache, logger } = deps;

      let result;
      try {
        result = await cache.get(config, watcher);
      } catch {
        throw new MetaWatcherUnavailable('compute preview');
      }

      let targetNode;
      if (query.path) {
        targetNode = findNode(result.tree, normalizePath(query.path));
        if (!targetNode) throw new MetaNotFound(capArg(query.path));
      } else {
        // The meta the next tick would pick, as a dry run.
        const { winner } = await selectNext(
          result.entries,
          { config, watcher, logger },
          {
            dryRun: true,
            deadline,
            isGuarded: (path) => deps.queue.guard.has(path),
          },
        );
        if (!winner) {
          return {
            status: 200,
            body: { message: 'No stale metas found. Nothing to synthesize.' },
          } as const;
        }
        targetNode = winner.node;
      }

      return { status: 200, body: await forecast(targetNode, deps) } as const;
    },
  };
}

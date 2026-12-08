/**
 * The critic phase: evaluate `_content`, and complete the cycle when every
 * phase is fresh.
 *
 * @module orchestrator/runCritic
 */

import { createSnapshot, pruneArchive } from '../archive/index.js';
import type { MetaNode } from '../discovery/index.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import {
  criticSuccess,
  isFullyFresh,
  phaseRunning,
} from '../phaseState/index.js';
import { getDefaultCriticPrompt } from '../prompts/index.js';
import type { MetaJson, PhaseState } from '../schema/index.js';
import { buildCriticTask } from './buildTask.js';
import { buildContextPackage } from './contextPackage.js';
import { parseCriticOutput } from './parseOutput.js';
import {
  type FinalizeBase,
  handlePhaseFailure,
  persistPhaseState,
  type PhaseConfig,
  type PhaseResult,
  type ProgressCallback,
  type RunOptions,
  tokenUpdates,
} from './phaseCommon.js';

export async function runCritic(
  node: MetaNode,
  currentMeta: MetaJson,
  phaseState: PhaseState,
  config: PhaseConfig,
  executor: MetaExecutor,
  watcher: WatcherClient,
  structureHash: string,
  onProgress?: ProgressCallback,
  logger?: MinimalLogger,
  options: RunOptions = {},
): Promise<PhaseResult> {
  let ps = phaseRunning(phaseState, 'critic');
  const base: FinalizeBase = {
    metaPath: node.metaPath,
    current: currentMeta,
    config,
    structureHash,
    caller: 'critic',
    logger,
  };

  const ctx = await buildContextPackage(node, currentMeta, watcher, logger, {
    previousBuildAt: options.previousBuildAt,
    defaultSteer: config.defaultSteer,
  });

  // Build critic task using current meta's _content
  const metaForCritic: MetaJson = { ...currentMeta };

  try {
    await onProgress?.({
      type: 'phase_start',
      path: node.ownerPath,
      phase: 'critic',
    });
    const criticStart = Date.now();
    const criticTask = buildCriticTask(ctx, metaForCritic, config);
    const result = await executor.spawn(criticTask, {
      thinking: config.thinking,
      label: 'meta-critic',
    });
    const feedback = parseCriticOutput(result.output);
    const criticTokens = result.tokens;

    // Critic success: critic → fresh
    ps = criticSuccess(ps);
    const cycleComplete = isFullyFresh(ps);

    const updates: Partial<MetaJson> = {
      _feedback: feedback,
      _critic: getDefaultCriticPrompt(),
      ...tokenUpdates('critic', criticTokens, currentMeta),
      _error: undefined,
    };

    // Full-cycle completion: increment _synthesisCount, archive, emit.
    // Per spec: architect resets to 0, full-cycle increments on top.
    if (cycleComplete) {
      updates._synthesisCount = (currentMeta._synthesisCount ?? 0) + 1;
    }

    const updatedMeta = await persistPhaseState(base, ps, updates);

    // Archive on full-cycle only
    if (cycleComplete) {
      await createSnapshot(node.metaPath, updatedMeta);
      await pruneArchive(node.metaPath, config.maxArchive);
    }

    await onProgress?.({
      type: 'phase_complete',
      path: node.ownerPath,
      phase: 'critic',
      tokens: criticTokens,
      durationMs: Date.now() - criticStart,
    });

    return {
      executed: true,
      phaseState: ps,
      updatedMeta,
      cycleComplete,
    };
  } catch (err) {
    return handlePhaseFailure('critic', err, executor, ps, base);
  }
}

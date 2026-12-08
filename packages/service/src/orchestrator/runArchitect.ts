/**
 * The architect phase: write the brief the builder works from, and record
 * what the attempt ran with.
 *
 * @module orchestrator/runArchitect
 */

import type { MetaNode } from '../discovery/index.js';
import { readRelatedMetas } from '../inputs/index.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import {
  architectSuccess,
  phaseFailed,
  phaseRunning,
} from '../phaseState/index.js';
import { getDefaultArchitectPrompt } from '../prompts/index.js';
import type { MetaJson, PhaseState } from '../schema/index.js';
import { buildArchitectTask } from './buildTask.js';
import { buildContextPackage } from './contextPackage.js';
import { emptyBriefFailure, isEmptyBrief } from './emptyBrief.js';
import { parseArchitectOutput } from './parseOutput.js';
import {
  type FinalizeBase,
  handlePhaseFailure,
  hashAncestorBuilder,
  persistPhaseState,
  type PhaseConfig,
  type PhaseResult,
  type ProgressCallback,
  type RunOptions,
  tokenUpdates,
} from './phaseCommon.js';
import { architectRecord, withRecord } from './phaseInputs.js';

export async function runArchitect(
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
  let ps = phaseRunning(phaseState, 'architect');
  const base: FinalizeBase = {
    metaPath: node.metaPath,
    current: currentMeta,
    config,
    structureHash,
    caller: 'architect',
    logger,
  };

  // Taken before the scope walk (Decision 282(h)).
  const attemptedAt = new Date().toISOString();
  const related = await readRelatedMetas(currentMeta, node);
  const ctx = await buildContextPackage(node, currentMeta, watcher, logger, {
    related,
    previousBuildAt: options.previousBuildAt,
    defaultSteer: config.defaultSteer,
  });
  // Every attempt that reaches the spawn records what it ran with, success
  // or failure, a spawn the gateway refuses included (Decisions 274, 278).
  // An aborted attempt gets no record: the abort route saves only the
  // failure (_phaseState, _error ABORT). Task 40 makes the runner record it.
  const inputs: Partial<MetaJson> = {
    _inputs: withRecord(currentMeta, {
      architect: architectRecord(currentMeta, related, config, attemptedAt),
    }),
  };
  let spawned = false;

  try {
    await onProgress?.({
      type: 'phase_start',
      path: node.ownerPath,
      phase: 'architect',
    });
    const phaseStart = Date.now();
    const architectTask = buildArchitectTask(ctx, currentMeta, config);
    spawned = true;
    const result = await executor.spawn(architectTask, {
      thinking: config.thinking,
      label: 'meta-architect',
    });
    const builderBrief = parseArchitectOutput(result.output);
    const architectTokens = result.tokens;

    // An empty brief is never stored and the builder never runs on one
    // (#232; Decisions 224, 236): the attempt fails, and counts.
    if (isEmptyBrief(builderBrief)) {
      const failure = emptyBriefFailure(
        currentMeta,
        result.output.length,
        architectTokens,
        config.emptyBriefRetries,
      );
      const failedPs = phaseFailed(ps, 'architect');
      const updatedMeta = await persistPhaseState(base, failedPs, {
        ...failure,
        ...inputs,
      });
      return {
        executed: true,
        phaseState: failedPs,
        updatedMeta,
        error: failure._error,
      };
    }

    // Architect success: architect → fresh, _synthesisCount → 0
    ps = architectSuccess(ps);

    const architectUpdates: Partial<MetaJson> = {
      _builder: builderBrief,
      _architect: getDefaultArchitectPrompt(),
      _synthesisCount: 0,
      ...tokenUpdates('architect', architectTokens, currentMeta),
      _generatedAt: new Date().toISOString(),
      _error: undefined,
      // A non-empty brief ends the run of empty ones (Decision 236).
      _emptyBrief: undefined,
      ...inputs,
    };
    const ancestorHash = hashAncestorBuilder(ctx.ancestorBuilder);
    if (ancestorHash) architectUpdates._ancestorBuilderHash = ancestorHash;

    const updatedMeta = await persistPhaseState(base, ps, architectUpdates);

    await onProgress?.({
      type: 'phase_complete',
      path: node.ownerPath,
      phase: 'architect',
      tokens: architectTokens,
      durationMs: Date.now() - phaseStart,
    });

    return { executed: true, phaseState: ps, updatedMeta };
  } catch (err) {
    return handlePhaseFailure(
      'architect',
      err,
      executor,
      ps,
      base,
      spawned ? inputs : undefined,
    );
  }
}

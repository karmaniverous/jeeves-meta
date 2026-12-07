/**
 * The builder phase: write `_content` from the brief, and record what the
 * build ran with.
 *
 * @module orchestrator/runBuilder
 */

import { readFile } from 'node:fs/promises';

import type { MetaNode } from '../discovery/index.js';
import { SpawnTimeoutError } from '../executor/index.js';
import { readRelatedMetas } from '../inputs/index.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import { builderSuccess, phaseRunning } from '../phaseState/index.js';
import type { MetaJson, PhaseState } from '../schema/index.js';
import { buildBuilderTask } from './buildTask.js';
import { buildContextPackage } from './contextPackage.js';
import { parseBuilderOutput } from './parseOutput.js';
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
import { builderRecord, withRecord } from './phaseInputs.js';

export async function runBuilder(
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
  let ps = phaseRunning(phaseState, 'builder');
  const base: FinalizeBase = {
    metaPath: node.metaPath,
    current: currentMeta,
    config,
    structureHash,
  };

  // Taken before the scope walk (Decision 282(h)).
  const startedAt = new Date().toISOString();
  const related = await readRelatedMetas(currentMeta, node);
  const ctx = await buildContextPackage(node, currentMeta, watcher, logger, {
    related,
    previousBuildAt: options.previousBuildAt,
    defaultSteer: config.defaultSteer,
  });
  // Each build records what it ran with (Decision 278).
  const inputs: Partial<MetaJson> = {
    _inputs: withRecord(currentMeta, {
      builder: builderRecord(currentMeta, related, startedAt),
    }),
  };

  try {
    await onProgress?.({
      type: 'phase_start',
      path: node.ownerPath,
      phase: 'builder',
    });
    const builderStart = Date.now();
    const builderTask = buildBuilderTask(ctx, currentMeta, config);
    const result = await executor.spawn(builderTask, {
      thinking: config.thinking,
      label: 'meta-builder',
    });

    const rawOutput = result.output;
    // Exact match only — ANNOUNCE_SKIP as the entire output means "no update."
    // A trailing sentinel on valid output (e.g. JSON + ANNOUNCE_SKIP) is handled
    // by stripSentinel() inside parseBuilderOutput and is NOT a skip.
    const isSkip = rawOutput.trim() === 'ANNOUNCE_SKIP';

    if (isSkip) {
      // ANNOUNCE_SKIP: preserve existing _content, bump _generatedAt only
      ps = builderSuccess(ps);
      // A skip records its inputs but not a new brief: it built nothing
      // from it, so the previous build's brief hash stands.
      const skipRecord = builderRecord(currentMeta, related, startedAt);
      skipRecord.brief = currentMeta._inputs?.builder?.brief;
      const skipUpdates: Partial<MetaJson> = {
        ...tokenUpdates('builder', result.tokens),
        _generatedAt: new Date().toISOString(),
        _error: undefined,
        _inputs: withRecord(currentMeta, { builder: skipRecord }),
      };
      const ancestorHash = hashAncestorBuilder(ctx.ancestorBuilder);
      if (ancestorHash) skipUpdates._ancestorBuilderHash = ancestorHash;

      const updatedMeta = await persistPhaseState(base, ps, skipUpdates);

      await onProgress?.({
        type: 'phase_complete',
        path: node.ownerPath,
        phase: 'builder',
        tokens: result.tokens,
        durationMs: Date.now() - builderStart,
      });

      return { executed: true, phaseState: ps, updatedMeta };
    }

    const builderOutput = parseBuilderOutput(rawOutput);
    if (!builderOutput) {
      throw new Error(
        'Builder output is not valid JSON — expected { _content|content: string, ... }. ' +
          'Raw output (' +
          rawOutput.length.toString() +
          ' chars) did not match any JSON extraction strategy.',
      );
    }
    const builderTokens = result.tokens;

    // Builder success: builder → fresh, critic → pending
    ps = builderSuccess(ps);

    const builderUpdates: Partial<MetaJson> = {
      _content: builderOutput.content,
      _state: builderOutput.state,
      ...tokenUpdates('builder', builderTokens),
      _generatedAt: new Date().toISOString(),
      _error: undefined,
      ...builderOutput.fields,
      ...inputs,
    };
    const ancestorHash = hashAncestorBuilder(ctx.ancestorBuilder);
    if (ancestorHash) builderUpdates._ancestorBuilderHash = ancestorHash;

    const updatedMeta = await persistPhaseState(base, ps, builderUpdates);

    await onProgress?.({
      type: 'phase_complete',
      path: node.ownerPath,
      phase: 'builder',
      tokens: builderTokens,
      durationMs: Date.now() - builderStart,
    });

    return { executed: true, phaseState: ps, updatedMeta };
  } catch (err) {
    // §4.6 partial _state recovery on timeout
    let partialState: Partial<MetaJson> | undefined;
    if (err instanceof SpawnTimeoutError) {
      try {
        const raw = await readFile(err.outputPath, 'utf8');
        const partial = parseBuilderOutput(raw);
        if (
          partial !== null &&
          partial.state !== undefined &&
          JSON.stringify(partial.state) !== JSON.stringify(currentMeta._state)
        ) {
          partialState = { _state: partial.state };
        }
      } catch {
        // Could not read partial output — no state recovery
      }
    }

    return handlePhaseFailure('builder', err, executor, ps, base, partialState);
  }
}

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
import {
  declineAllowed,
  declinedPhaseState,
  declineUpdates,
  InvalidDeclineError,
} from './builderDecline.js';
import { logBuilderParseFailure } from './builderDiagnostic.js';
import { buildBuilderTask } from './buildTask.js';
import { buildContextPackage } from './contextPackage.js';
import { parseBuilderDecline, parseBuilderOutput } from './parseOutput.js';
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
    caller: 'builder',
    logger,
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
      signal: options.signal,
    });

    const rawOutput = result.output;
    const decline = parseBuilderDecline(rawOutput);
    let builderUpdates: Partial<MetaJson>;
    if (decline) {
      // Allowed only for an unchanged brief over existing _content (255).
      if (!declineAllowed(currentMeta))
        throw new InvalidDeclineError(decline.reason);
      // _content and the builder's other outputs stay; the critic has
      // nothing new to review (Decisions 235, 239).
      ps = declinedPhaseState(ps);
      builderUpdates = {
        ...declineUpdates(),
        ...tokenUpdates('builder', result.tokens, currentMeta),
        ...inputs,
      };
    } else {
      const builderOutput = parseBuilderOutput(rawOutput);
      if (!builderOutput) {
        await logBuilderParseFailure(
          logger,
          node.ownerPath,
          rawOutput,
          executor,
          result.sessionKey,
        );
        throw new Error(
          'Builder output is not valid JSON — expected { _content|content: string, ... }. ' +
            'Raw output (' +
            rawOutput.length.toString() +
            ' chars) did not match any JSON extraction strategy.',
        );
      }
      // Builder success: builder → fresh, critic → pending
      ps = builderSuccess(ps);
      builderUpdates = {
        _content: builderOutput.content,
        _state: builderOutput.state,
        ...tokenUpdates('builder', result.tokens, currentMeta),
        _generatedAt: new Date().toISOString(),
        _error: undefined,
        ...builderOutput.fields,
        ...inputs,
      };
    }
    const ancestorHash = hashAncestorBuilder(ctx.ancestorBuilder);
    if (ancestorHash) builderUpdates._ancestorBuilderHash = ancestorHash;

    const updatedMeta = await persistPhaseState(base, ps, builderUpdates);

    await onProgress?.({
      type: 'phase_complete',
      path: node.ownerPath,
      phase: 'builder',
      tokens: result.tokens,
      durationMs: Date.now() - builderStart,
      ...(decline ? { declined: true, reason: decline.reason } : {}),
    });

    // A decline completes the cycle; the runner counts it and archives
    // nothing (Decision 239).
    return decline
      ? {
          executed: true,
          phaseState: ps,
          updatedMeta,
          declined: decline,
          cycleComplete: true,
        }
      : { executed: true, phaseState: ps, updatedMeta };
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

/**
 * `computeInvalidation`: the shape `/preview`, `POST /synthesize` and the
 * scheduler's Tier 2 have used since 0.15, kept as a thin wrapper over the
 * two computations of Decision 253 (change detection, then the owed-phase
 * rule) until the routes call them directly (0.21.0 Dev Plan task 22).
 *
 * @module phaseState/invalidate
 */

import type { MetaNode } from '../discovery/types.js';
import {
  getDefaultArchitectPrompt,
  getDefaultCriticPrompt,
} from '../prompts/index.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson, PhaseState } from '../schema/index.js';
import type { ArchitectChange } from './assessChanges.js';
import {
  applyDetection,
  type ChangeDetection,
  detectChanges,
} from './detectChanges.js';
import {
  type PhaseRuleReason,
  resolvePhaseState,
} from './resolvePhaseState.js';

/**
 * Whether a persisted prompt snapshot differs from the current prompt.
 * Informational only: a prompt change never invalidates (#163).
 */
function isPromptStale(
  snapshot: string | undefined,
  resolved: string,
): boolean {
  return snapshot !== undefined && snapshot !== resolved;
}

/** Architect-level invalidation reasons. */
export type ArchitectInvalidator = ArchitectChange | PhaseRuleReason;

/** Informational input status for a meta (exposed in /preview). */
export interface InputStatus {
  structureHash: string;
  steerChanged: boolean;
  architectChanged: boolean;
  criticChanged: boolean;
  crossRefsDeclChanged: boolean;
  crossRefContentChanged: boolean;
}

/** Result of computing invalidation for a single meta. */
export interface InvalidationResult {
  /** The owed-phase rule applied to the detected phase state. */
  phaseState: PhaseState;
  architectInvalidators: ArchitectInvalidator[];
  inputStatus: InputStatus;
  /** The full detection, for callers that persist it. */
  detection: ChangeDetection;
}

/**
 * Detect changes for one meta, then apply the owed-phase rule.
 *
 * Detection compares the meta's inputs with `_inputs` (what each phase last
 * ran with), not with its latest archive (Decision 231). Own-file edits are
 * found by an mtime check on the meta's own scope files (Decision 238).
 * Nothing is persisted here.
 *
 * @param meta - Current meta.json content.
 * @param scopeFiles - Its scope files.
 * @param config - Service config.
 * @param node - Its node.
 * @returns The phase state, the architect invalidators and the input status.
 */
export async function computeInvalidation(
  meta: MetaJson,
  scopeFiles: string[],
  config: Pick<
    ServiceConfig,
    'architectEvery' | 'skipUnchanged' | 'defaultSteer'
  >,
  node: MetaNode,
): Promise<InvalidationResult> {
  const detection = await detectChanges(meta, node, config, scopeFiles);
  const rule = resolvePhaseState(applyDetection(meta, detection), config);
  const changes = detection.architectChanges;
  return {
    phaseState: rule.phaseState,
    architectInvalidators: [...changes, ...rule.reasons],
    inputStatus: {
      structureHash: detection.structureHash,
      steerChanged: changes.includes('steer'),
      architectChanged: isPromptStale(
        meta._architect,
        getDefaultArchitectPrompt(),
      ),
      criticChanged: isPromptStale(meta._critic, getDefaultCriticPrompt()),
      crossRefsDeclChanged: changes.includes('_crossRefs'),
      crossRefContentChanged:
        detection.builderChanges.includes('crossRefContent'),
    },
    detection,
  };
}

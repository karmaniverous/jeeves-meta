/**
 * `/preview`'s informational `inputStatus` (Decision 259): what change
 * detection found, as flags, plus whether the stored prompt snapshots
 * differ from the current prompts. Pure, but reads the prompt files.
 *
 * @module phaseState/inputStatus
 */

import type { MetaResponse } from '@karmaniverous/jeeves-meta-core';

import {
  getDefaultArchitectPrompt,
  getDefaultCriticPrompt,
} from '../prompts/index.js';
import type { MetaJson } from '../schema/index.js';
import type { ChangeDetection } from './detectChanges.js';

/** A `/preview` detail body (not the nothing-stale message). */
type PreviewDetail = Exclude<MetaResponse<'preview'>, { message: string }>;

/** Informational input status for a meta: core's preview schema. */
export type InputStatus = PreviewDetail['inputStatus'];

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

/**
 * The input status of a meta, from what change detection found.
 *
 * @param meta - The meta.json content, as read.
 * @param detection - What change detection found.
 * @returns The flags.
 */
export function inputStatusOf(
  meta: MetaJson,
  detection: ChangeDetection,
): InputStatus {
  const { architectChanges, builderChanges } = detection;
  return {
    structureHash: detection.structureHash,
    steerChanged: architectChanges.includes('steer'),
    architectChanged: isPromptStale(
      meta._architect,
      getDefaultArchitectPrompt(),
    ),
    criticChanged: isPromptStale(meta._critic, getDefaultCriticPrompt()),
    crossRefsDeclChanged: architectChanges.includes('_crossRefs'),
    crossRefContentChanged: builderChanges.includes('crossRefContent'),
    scopeEdited: builderChanges.includes('scopeEdited'),
    childContentChanged: builderChanges.includes('childContent'),
  };
}

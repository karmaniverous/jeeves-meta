/**
 * Change detection (Tier 2), the I/O half of Decision 253's two
 * computations: read a meta's current inputs and compare them with what
 * its phases last ran with. It persists nothing; actors (Tier 2,
 * `POST /synthesize`, the runner) persist what it returns, and `/preview`
 * shows it.
 *
 * @module phaseState/detectChanges
 */

import { ownScopeFiles } from '../discovery/scope.js';
import type { MetaNode } from '../discovery/types.js';
import {
  effectiveSteer,
  hashCrossRefs,
  hashRelated,
  hashText,
  isBuilt,
  latestTime,
  missingBaselines,
  readRelatedMetas,
  type RelatedMetas,
} from '../inputs/index.js';
import { hasModifiedAfter } from '../mtimeFilter.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaInputs, MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import {
  assessChanges,
  type Assessment,
  type ObservedInputs,
} from './assessChanges.js';
import { derivePhaseState } from './derivePhaseState.js';

/** Config that change detection reads. */
export type DetectionConfig = Pick<
  ServiceConfig,
  'skipUnchanged' | 'defaultSteer'
>;

/** What change detection found for one meta. */
export interface ChangeDetection extends Assessment {
  /** The structure hash of its current scope. */
  structureHash: string;
  /** Its `_inputs`, with any missing baseline; undefined if none was. */
  baselines: MetaInputs | undefined;
  /** Its current inputs. */
  observed: ObservedInputs;
}

/**
 * Detect what changed in a meta's inputs (Decisions 229, 231, 238, 244,
 * 245, 251(c), 253, 265(b), 274, 277).
 *
 * @param meta - The meta.json content.
 * @param node - The meta's node.
 * @param config - Service config (`skipUnchanged`, `defaultSteer`).
 * @param scopeFiles - Its scope files, from `getScopeFiles`.
 * @param now - The current time, for baselines of metas with no time.
 * @returns The invalidated phase state, what changed, and the baselines.
 */
export async function detectChanges(
  meta: MetaJson,
  node: MetaNode,
  config: DetectionConfig,
  scopeFiles: string[],
  now: Date = new Date(),
): Promise<ChangeDetection> {
  // Change times are needed only for a pre-0.21 builder baseline.
  const related = await readRelatedMetas(meta, node, {
    changedAt: isBuilt(meta) && !meta._inputs?.builder,
  });
  const baselines = missingBaselines(meta, related, now.toISOString());
  const records = baselines ?? meta._inputs ?? {};
  const observed = observeInputs(
    meta,
    node,
    config,
    scopeFiles,
    related,
    records,
  );
  return {
    ...assessChanges(meta, derivePhaseState(meta), records, observed, config),
    structureHash: observed.structureHash,
    baselines,
    observed,
  };
}

/** A meta's current inputs, as hashes, and whether its own files changed. */
function observeInputs(
  meta: MetaJson,
  node: MetaNode,
  config: DetectionConfig,
  scopeFiles: string[],
  related: RelatedMetas,
  records: MetaInputs,
): ObservedInputs {
  // Edits since the builder last started or the architect last attempted,
  // whichever is later (Decision 274(c)); a meta with neither is not checked.
  const since = latestTime(
    records.builder?.startedAt,
    records.architect?.attemptedAt,
  );
  return {
    structureHash: computeStructureHash(scopeFiles),
    steer: hashText(effectiveSteer(meta, config)),
    crossRefs: hashCrossRefs(meta._crossRefs),
    childContent: hashRelated(related.children),
    crossRefContent: hashRelated(related.crossRefs),
    scopeEdited:
      since !== undefined &&
      hasModifiedAfter(ownScopeFiles(node, scopeFiles), since),
  };
}

/**
 * The meta an actor writes after detection: its phase state, baselines and
 * any lifted rejection. `/preview` uses it in memory.
 *
 * @param meta - The meta.json content detection read.
 * @param detection - What detection found.
 * @returns The updated meta.
 */
export function applyDetection(
  meta: MetaJson,
  detection: ChangeDetection,
): MetaJson {
  const updated: MetaJson = {
    ...meta,
    ...detection.patch,
    _phaseState: detection.phaseState,
  };
  if (detection.baselines) updated._inputs = detection.baselines;
  return updated;
}

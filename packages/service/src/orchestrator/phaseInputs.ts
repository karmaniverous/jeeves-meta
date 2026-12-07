/**
 * The `_inputs` records each phase writes (0.21.0 spec, 4.1.3
 * *Change-detection records*; Decisions 245(3), 274, 278, 282(h)).
 *
 * @module orchestrator/phaseInputs
 */

import {
  effectiveSteer,
  hashCrossRefs,
  hashRelated,
  hashText,
  type RelatedMetas,
} from '../inputs/index.js';
import type {
  ArchitectInputs,
  BuilderInputs,
  MetaJson,
} from '../schema/index.js';
import type { PhaseConfig } from './phaseCommon.js';

/**
 * The record of an architect attempt: the effective steer and `_crossRefs`
 * it ran with, when it started, and the children and cross-refs it saw.
 *
 * @param meta - The meta.json the attempt read.
 * @param related - The children and cross-refs it saw.
 * @param config - Config, for `defaultSteer`.
 * @param attemptedAt - Taken before the scope walk.
 * @returns The architect record.
 */
export function architectRecord(
  meta: MetaJson,
  related: RelatedMetas,
  config: PhaseConfig,
  attemptedAt: string,
): ArchitectInputs {
  return {
    steer: hashText(effectiveSteer(meta, config)),
    crossRefs: hashCrossRefs(meta._crossRefs),
    attemptedAt,
    childContent: hashRelated(related.children),
    crossRefContent: hashRelated(related.crossRefs),
  };
}

/**
 * The record of a build: when it started, the brief it built from, and the
 * children and cross-refs it saw.
 *
 * @param meta - The meta.json the build read.
 * @param related - The children and cross-refs it saw.
 * @param startedAt - Taken before the scope walk.
 * @returns The builder record.
 */
export function builderRecord(
  meta: MetaJson,
  related: RelatedMetas,
  startedAt: string,
): BuilderInputs {
  return {
    startedAt,
    brief: hashText(meta._builder),
    childContent: hashRelated(related.children),
    crossRefContent: hashRelated(related.crossRefs),
  };
}

/**
 * The meta's `_inputs` with one phase's record replaced.
 *
 * @param meta - The meta.json content.
 * @param record - The phase's new record.
 * @returns The `_inputs` to write.
 */
export function withRecord(
  meta: MetaJson,
  record: { architect: ArchitectInputs } | { builder: BuilderInputs },
): NonNullable<MetaJson['_inputs']> {
  return { ...meta._inputs, ...record };
}

/**
 * Baselines for metas with no `_inputs` record (0.21.0 spec, 4.1.3
 * *Change-detection records*; Decisions 246, 260, 269, 274, 276, 278, 281,
 * 282(b), 284(a)). Pure: the caller reads the related metas and decides
 * whether to persist. Only actors persist (Tier 2, `POST /synthesize`, the
 * runner); `/preview` uses them in memory.
 *
 * @module inputs/baselines
 */

import type {
  ArchitectInputs,
  BuilderInputs,
  ContentHashes,
  MetaInputs,
  MetaJson,
} from '../schema/index.js';
import { EMPTY_HASH, hashCrossRefs, hashText } from './hash.js';
import type { RelatedMeta, RelatedMetas } from './related.js';
import { ownSteer } from './steer.js';

/**
 * Whether a meta has been built: it has `_content` (Decision 282(b)).
 *
 * @param meta - The meta.json content.
 * @returns True when the meta has `_content`.
 */
export function isBuilt(meta: MetaJson): boolean {
  return Boolean(meta._content);
}

/**
 * Hash each related meta's `_content`. With `changedAfter`, one whose
 * content changed later than that time is recorded as changed: the empty
 * hash, so the meta rebuilds once (Decision 281).
 *
 * @param related - The children or cross-refs.
 * @param changedAfter - The meta's own `_generatedAt`, for a pre-0.21
 *   builder baseline.
 * @returns Each owner path mapped to its hash.
 */
export function hashRelated(
  related: readonly RelatedMeta[],
  changedAfter?: string,
): ContentHashes {
  const after = changedAfter === undefined ? NaN : Date.parse(changedAfter);
  const hashes: ContentHashes = {};
  for (const r of related) {
    const newer = r.changedAt !== undefined && Date.parse(r.changedAt) > after;
    hashes[r.path] = newer ? EMPTY_HASH : hashText(r.content);
  }
  return hashes;
}

/**
 * The architect baseline of a meta whose architect ran before 0.21 (it has
 * `_content` or a `_builder`): its own `_steer`, which every pre-0.21
 * architect ran with, its current `_crossRefs`, and the current child and
 * cross-ref hashes.
 */
function architectBaseline(
  meta: MetaJson,
  related: RelatedMetas,
  now: string,
): ArchitectInputs {
  return {
    steer: hashText(ownSteer(meta)),
    crossRefs: hashCrossRefs(meta._crossRefs),
    attemptedAt: meta._generatedAt ?? now,
    childContent: hashRelated(related.children),
    crossRefContent: hashRelated(related.crossRefs),
  };
}

/**
 * The builder baseline of a meta built before 0.21: no `brief`, and a child
 * or cross-ref newer than the meta is recorded as changed.
 */
function builderBaseline(
  meta: MetaJson,
  related: RelatedMetas,
  now: string,
): BuilderInputs {
  return {
    startedAt: meta._generatedAt ?? now,
    childContent: hashRelated(related.children, meta._generatedAt),
    crossRefContent: hashRelated(related.crossRefs, meta._generatedAt),
  };
}

/**
 * The `_inputs` a meta should hold once its missing baselines are written,
 * or undefined when none is missing.
 *
 * - Never built and never attempted: none (its architect records its first
 *   attempt).
 * - Architect ran before 0.21 (`_content` or `_builder`), no record: the
 *   architect baseline.
 * - Built (has `_content`), no builder record: the builder baseline. A
 *   meta never built gets none: its first build treats everything as new
 *   (Decision 276).
 *
 * @param meta - The meta.json content.
 * @param related - Its children and cross-refs.
 * @param now - The current time, for a meta with no `_generatedAt`.
 * @returns The complete `_inputs` to write, or undefined.
 */
export function missingBaselines(
  meta: MetaJson,
  related: RelatedMetas,
  now: string,
): MetaInputs | undefined {
  const inputs: MetaInputs = { ...meta._inputs };
  let added = false;
  if (!inputs.architect && (isBuilt(meta) || meta._builder !== undefined)) {
    inputs.architect = architectBaseline(meta, related, now);
    added = true;
  }
  if (!inputs.builder && isBuilt(meta)) {
    inputs.builder = builderBaseline(meta, related, now);
    added = true;
  }
  return added ? inputs : undefined;
}

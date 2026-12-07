/**
 * Change-detection records: hashes, related metas and baselines.
 *
 * @module inputs
 */

export { hashRelated, isBuilt, missingBaselines } from './baselines.js';
export { contentChanged, latestTime } from './compare.js';
export { hashCrossRefs, hashText } from './hash.js';
export {
  readRelatedMetas,
  type RelatedMeta,
  type RelatedMetas,
} from './related.js';
export { effectiveSteer } from './steer.js';

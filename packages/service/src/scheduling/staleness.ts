/**
 * Staleness scores for display: the bound on a never-synthesized meta's
 * staleness and the normalized score. Pure. Edit detection is change
 * detection's (`phaseState/detectChanges`, Decision 245).
 *
 * @module scheduling/staleness
 */

/** Maximum staleness for never-synthesized metas (1 year in seconds). */
export const MAX_STALENESS_SECONDS = 365 * 86_400;

/**
 * Compute a normalized staleness score (0–1) for display purposes.
 *
 * Uses the same depth/emphasis weighting as candidate selection,
 * normalized to a 30-day window.
 *
 * @param stalenessSeconds - Raw staleness in seconds (null = never synthesized).
 * @param depth - Meta tree depth.
 * @param emphasis - Scheduling emphasis multiplier.
 * @param depthWeight - Depth weighting exponent from config.
 * @returns Normalized score between 0 and 1.
 */
export function computeStalenessScore(
  stalenessSeconds: number | null,
  depth: number,
  emphasis: number,
  depthWeight: number,
): number {
  if (stalenessSeconds === null) return 1;
  const depthFactor = Math.pow(1 + depthWeight, depth);
  return Math.min(
    1,
    (stalenessSeconds * depthFactor * emphasis) / (30 * 86400),
  );
}

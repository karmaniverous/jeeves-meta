/**
 * Shapes that several jeeves-meta response schemas share. Pure.
 *
 * @module catalog/responseParts
 */

import { z } from 'zod';

import { phaseNames } from '../phases.js';

/** A phase name, or `null` when a meta owes nothing. */
export const owedPhase = () => z.enum(phaseNames).nullable();

/** Per-phase token counts. */
export const tokensSchema = z.object({
  /** Tokens of the architect, which writes the brief. */
  architect: z.number(),
  /** Tokens of the builder, which writes the content. */
  builder: z.number(),
  /** Tokens of the critic, which reviews the content. */
  critic: z.number(),
});

/** How stale one meta is. */
export const stalenessSchema = z.object({
  /**
   * Whole seconds since `_generatedAt`: the last synthesis, or the last check
   * that found nothing to do. `null` when neither has happened.
   */
  seconds: z.number().nullable(),
  /**
   * The same weighted by `_depth` (0 if unset, whatever its place in the
   * tree) and emphasis, as a share of 30 days: 0 to 1, two decimals. 1 also
   * when `seconds` is `null`. For display; the scheduler ranks by its own
   * effective staleness.
   */
  score: z.number(),
});

/** `meta.json` content, projected; user properties pass through. */
export const metaContentSchema = z.looseObject({});

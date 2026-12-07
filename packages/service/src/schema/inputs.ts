/**
 * Zod schemas for the change-detection records in meta.json (0.21.0 spec,
 * 4.1.3 *Change-detection records*; Decisions 231, 236, 245, 274, 278).
 *
 * Every value is a hash except the two times. A missing or deleted child or
 * cross-ref hashes as the empty string (Decision 251(c)).
 *
 * @module schema/inputs
 */

import { z } from 'zod';

/** Each child or cross-ref owner path mapped to the hash of its `_content`. */
export const contentHashesSchema = z.record(z.string(), z.string());

/** What the architect last ran with: written at every attempt. */
export const architectInputsSchema = z.object({
  /** Hash of the effective steer (own `_steer`, else `defaultSteer`). */
  steer: z.string(),
  /** Hash of the `_crossRefs` declaration. */
  crossRefs: z.string(),
  /** When the attempt started, taken before the scope walk. ISO 8601. */
  attemptedAt: z.iso.datetime(),
  /** Hashes of the children's `_content` the architect saw. */
  childContent: contentHashesSchema,
  /** Hashes of the cross-refs' `_content` the architect saw. */
  crossRefContent: contentHashesSchema,
});

/** What the builder last ran with: written at every build. */
export const builderInputsSchema = z.object({
  /** When the build started, taken before the scope walk. ISO 8601. */
  startedAt: z.iso.datetime(),
  /** Hash of the brief it built from; absent in a pre-0.21 baseline. */
  brief: z.string().optional(),
  /** Hashes of the children's `_content` the builder saw. */
  childContent: contentHashesSchema,
  /** Hashes of the cross-refs' `_content` the builder saw. */
  crossRefContent: contentHashesSchema,
});

/** `_inputs`: what each phase last ran with (Decision 278). */
export const metaInputsSchema = z.object({
  architect: architectInputsSchema.optional(),
  builder: builderInputsSchema.optional(),
});

/** `_emptyBrief`: consecutive empty architect briefs (Decision 236). */
export const emptyBriefSchema = z.object({
  /** Consecutive empty briefs. */
  attempts: z.number().int().min(1),
  /** Characters in the last output, whitespace included. */
  outputChars: z.number().int().min(0),
  /** Tokens the last attempt used, when the gateway reported them. */
  tokens: z.number().int().min(0).optional(),
});

export type ContentHashes = z.infer<typeof contentHashesSchema>;
export type ArchitectInputs = z.infer<typeof architectInputsSchema>;
export type BuilderInputs = z.infer<typeof builderInputsSchema>;
export type MetaInputs = z.infer<typeof metaInputsSchema>;

/**
 * Per-cycle context package computed by the orchestrator.
 *
 * Shared inputs that multiple subprocesses need are computed once
 * and serialized into each subprocess's task prompt.
 *
 * @module interfaces/MetaContext
 */

/**
 * Context package for a single synthesis cycle.
 *
 * The orchestrator computes this once per cycle from the meta path,
 * ownership tree, watcher walk results, and filesystem reads.
 */
export interface MetaContext {
  /** Absolute path to the .meta directory. */
  path: string;

  /** All files in scope (absolute paths). */
  scopeFiles: string[];

  /** Files changed since the builder last started (absolute paths). */
  deltaFiles: string[];

  /** Child _content outputs, keyed by relative path. */
  childMetas: Record<string, unknown>;

  /** Cross-referenced meta _content outputs, keyed by owner path. */
  crossRefMetas: Record<string, unknown>;

  /** Cross-ref owner paths whose `_content` is new to this build. */
  newCrossRefs?: string[];

  /** _content from the last cycle, or null on first run. */
  previousContent: string | null;

  /** _feedback from the last cycle, or null on first run. */
  previousFeedback: string | null;

  /** The effective steer (own `_steer`, else `defaultSteer`), or null. */
  steer: string | null;

  /** _state from the last cycle, or null on first run. */
  previousState: unknown;

  /** Archive snapshot file paths (for steer change detection, etc.). */
  archives: string[];

  /** Nearest ancestor meta's _builder output, if available. */
  ancestorBuilder?: string;
}

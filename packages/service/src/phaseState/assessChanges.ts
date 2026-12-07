/**
 * The pure half of change detection (Tier 2): compare what a meta's phases
 * last ran with (`_inputs`) with its current inputs, and invalidate or lift
 * accordingly (0.21.0 spec, 4.1.3 *Change-detection records*; Decisions
 * 231, 238, 244, 245, 253, 260, 265(b), 274, 277).
 *
 * @module phaseState/assessChanges
 */

import { contentChanged, isBuilt } from '../inputs/index.js';
import type {
  ContentHashes,
  MetaConfig,
  MetaInputs,
  MetaJson,
  PhaseState,
} from '../schema/index.js';
import {
  enforceInvariant,
  invalidateArchitect,
  invalidateBuilder,
} from './phaseTransitions.js';
import { isRejected } from './resolvePhaseState.js';

/** An input whose change invalidates the architect. */
export type ArchitectChange = 'structureHash' | 'steer' | '_crossRefs';

/** An input whose change invalidates the builder. */
export type BuilderChange =
  | 'scopeEdited'
  | 'structureHash'
  | 'childContent'
  | 'crossRefContent'
  | 'skipUnchanged';

/** The meta's inputs now, as hashes. */
export interface ObservedInputs {
  structureHash: string;
  /** Hash of the effective steer. */
  steer: string;
  /** Hash of the `_crossRefs` declaration. */
  crossRefs: string;
  childContent: ContentHashes;
  crossRefContent: ContentHashes;
  /** An own scope file changed after the later of the two record times. */
  scopeEdited: boolean;
}

/** What the comparison found. */
export interface Assessment {
  /** The stored phase state with the invalidations applied. */
  phaseState: PhaseState;
  architectChanges: ArchitectChange[];
  builderChanges: BuilderChange[];
  /** A rejection was lifted (Decision 244). */
  lifted: boolean;
  /** Fields to write onto the meta beside the phase state. */
  patch: Pick<MetaJson, '_error' | '_emptyBrief'>;
}

/**
 * Compare a meta's records with its current inputs.
 *
 * - The architect's record (steer, `_crossRefs`) is compared whenever it
 *   exists; the structure hash always is.
 * - The builder's record (children, cross-refs) is compared only for a
 *   built meta; own-file edits whenever either record has a time.
 * - A rejected meta is lifted by any of these, or by a child or cross-ref
 *   change against the architect's record (Decision 277). An edit or a
 *   child or cross-ref change keeps its attempt count (`_emptyBrief`); a
 *   steer, structure or `_crossRefs` change resets it (Decision 265(b)).
 * - With `skipUnchanged: false`, a built meta's builder is invalidated even
 *   when nothing changed (Decision 238).
 *
 * @param meta - The meta.json content.
 * @param stored - Its stored (derived) phase state.
 * @param records - Its `_inputs`, baselines included.
 * @param now - Its current inputs.
 * @param config - Config; `skipUnchanged` is read.
 * @returns The invalidated phase state and what changed.
 */
export function assessChanges(
  meta: MetaJson,
  stored: PhaseState,
  records: MetaInputs,
  now: ObservedInputs,
  config: Pick<MetaConfig, 'skipUnchanged'>,
): Assessment {
  const { architect, builder } = records;
  const progressive = meta._state !== undefined;
  const structureChanged = now.structureHash !== meta._structureHash;

  const architectChanges: ArchitectChange[] = [];
  if (structureChanged && !progressive) architectChanges.push('structureHash');
  if (architect && now.steer !== architect.steer) {
    architectChanges.push('steer');
  }
  if (architect && now.crossRefs !== architect.crossRefs) {
    architectChanges.push('_crossRefs');
  }

  const builderChanges: BuilderChange[] = [];
  if (now.scopeEdited) builderChanges.push('scopeEdited');
  // A progressive meta's cursor handles new files: builder, not architect.
  if (structureChanged && progressive) builderChanges.push('structureHash');
  const builtRecord = isBuilt(meta) ? builder : undefined;
  if (
    builtRecord &&
    contentChanged(builtRecord.childContent, now.childContent)
  ) {
    builderChanges.push('childContent');
  }
  if (
    builtRecord &&
    contentChanged(builtRecord.crossRefContent, now.crossRefContent)
  ) {
    builderChanges.push('crossRefContent');
  }

  if (isRejected(meta, stored)) {
    return assessRejected(
      stored,
      architectChanges,
      builderChanges,
      architect,
      now,
    );
  }

  if (!config.skipUnchanged && isBuilt(meta) && builderChanges.length === 0) {
    builderChanges.push('skipUnchanged');
  }

  let phaseState = stored;
  if (architectChanges.length > 0) phaseState = invalidateArchitect(phaseState);
  if (builderChanges.length > 0) phaseState = invalidateBuilder(phaseState);
  return {
    phaseState,
    architectChanges,
    builderChanges: [...new Set(builderChanges)],
    lifted: false,
    patch: {},
  };
}

/**
 * The phase state of a lifted rejection: the architect pending, a fresh
 * builder or critic stale behind it (Decision 244). Shared with a manual
 * trigger's lift (Decision 254).
 *
 * @param stored - The rejected meta's stored phase state.
 * @returns The lifted phase state.
 */
export function liftedPhaseState(stored: PhaseState): PhaseState {
  return enforceInvariant({
    architect: 'pending',
    builder: stored.builder === 'fresh' ? 'stale' : stored.builder,
    critic: stored.critic === 'fresh' ? 'stale' : stored.critic,
  });
}

/** Lift a rejected meta when anything it ran with changed. */
function assessRejected(
  stored: PhaseState,
  architectChanges: ArchitectChange[],
  builderChanges: BuilderChange[],
  architect: MetaInputs['architect'],
  now: ObservedInputs,
): Assessment {
  const changes = [...new Set(builderChanges)];
  if (architect && contentChanged(architect.childContent, now.childContent)) {
    changes.push('childContent');
  }
  if (
    architect &&
    contentChanged(architect.crossRefContent, now.crossRefContent)
  ) {
    changes.push('crossRefContent');
  }
  const builderSide = [...new Set(changes)];
  if (architectChanges.length === 0 && builderSide.length === 0) {
    return {
      phaseState: stored,
      architectChanges,
      builderChanges: [],
      lifted: false,
      patch: {},
    };
  }
  return {
    phaseState: liftedPhaseState(stored),
    architectChanges,
    builderChanges: builderSide,
    lifted: true,
    // A steer, structure or _crossRefs change resets the attempt count.
    patch:
      architectChanges.length > 0 || builderSide.includes('structureHash')
        ? { _error: undefined, _emptyBrief: undefined }
        : { _error: undefined },
  };
}

/**
 * Test fixtures for the phase scheduler's tests: a minimal node, meta and
 * candidate. Test-only; no I/O.
 *
 * @module phaseState/phaseScheduler.fixtures
 */

import type { MetaNode } from '../discovery/types.js';
import type { MetaJson, PhaseState } from '../schema/meta.js';
import type { PhaseCandidateInput } from './phaseScheduler.js';

/** Helper to create a minimal MetaNode stub. */
export function makeNode(metaPath: string, treeDepth = 0): MetaNode {
  return {
    metaPath,
    ownerPath: metaPath.replace(/\/.meta$/, ''),
    treeDepth,
    children: [],
    parent: null,
  };
}

/** Helper to create a minimal MetaJson stub. */
export function makeMeta(overrides: Partial<MetaJson> = {}): MetaJson {
  return {
    _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
    ...overrides,
  };
}

/** Helper to build a candidate entry. */
export function candidate(
  path: string,
  phaseState: PhaseState,
  opts: {
    actualStaleness?: number;
    locked?: boolean;
    disabled?: boolean;
    isOverride?: boolean;
    treeDepth?: number;
    meta?: Partial<MetaJson>;
  } = {},
): PhaseCandidateInput {
  return {
    node: makeNode(path, opts.treeDepth ?? 0),
    meta: makeMeta(opts.meta),
    phaseState,
    actualStaleness: opts.actualStaleness ?? 3600,
    locked: opts.locked ?? false,
    disabled: opts.disabled ?? false,
    isOverride: opts.isOverride,
  };
}

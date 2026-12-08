/**
 * One actor's view of one meta: read it, detect what changed in its
 * inputs, apply the owed-phase rule to the result (Decision 253), and,
 * when the caller persists, write what was found: the invalidated phase
 * state, any missing baseline and any lifted rejection (Decisions 244,
 * 260, 269). Reads `meta.json` and the scope; writes only in `persist`.
 *
 * @module scheduler/inspect
 */

import { getScopeFiles } from '../discovery/scope.js';
import type { MetaNode } from '../discovery/types.js';
import type { WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import { persistPhaseState } from '../orchestrator/runPhase.js';
import type { ChangeDetection } from '../phaseState/detectChanges.js';
import {
  applyDetection,
  detectChanges,
  resolvePhaseState,
} from '../phaseState/index.js';
import type { ResolvedPhaseState } from '../phaseState/resolvePhaseState.js';
import { readMetaJson } from '../readMetaJson.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';

/** What an inspection needs. */
export interface InspectDeps {
  config: ServiceConfig;
  watcher: WatcherClient;
}

/** Who persists an inspection, for the #212 diagnostics. */
export interface PersistBy {
  /** The caller's label (`tier2`, `synthesize`). */
  caller: string;
  logger?: MinimalLogger;
}

/** What an inspection found. */
export interface Inspection {
  /** The node inspected. */
  node: MetaNode;
  /** `meta.json` as read. */
  current: MetaJson;
  /** Its scope files. */
  scopeFiles: string[];
  /** What change detection found. */
  detection: ChangeDetection;
  /** The meta with the detection applied, in memory. */
  meta: MetaJson;
  /** The owed-phase rule over {@link Inspection.meta}. */
  rule: ResolvedPhaseState;
}

/**
 * Read a meta, detect its changes and apply the rule. Persists nothing.
 *
 * @param node - The meta's node.
 * @param deps - Config and watcher.
 * @returns The inspection.
 */
export async function inspectMeta(
  node: MetaNode,
  deps: InspectDeps,
): Promise<Inspection> {
  const current = await readMetaJson(node.metaPath);
  const { scopeFiles } = await getScopeFiles(node, deps.watcher);
  const detection = await detectChanges(current, node, deps.config, scopeFiles);
  const meta = applyDetection(current, detection);
  return {
    node,
    current,
    scopeFiles,
    detection,
    meta,
    rule: resolvePhaseState(meta, deps.config),
  };
}

/**
 * Persist what an inspection found: the detected phase state (a failed
 * phase stays failed; the rule retries it on read), any lifted rejection
 * and any missing baseline, plus the caller's extra fields.
 *
 * @param inspection - The inspection.
 * @param config - Service config.
 * @param by - Who persists it.
 * @param extra - Further fields to write.
 * @returns The meta as written.
 */
export async function persistInspection(
  inspection: Inspection,
  config: ServiceConfig,
  by: PersistBy,
  extra: Partial<MetaJson> = {},
): Promise<MetaJson> {
  const { node, current, detection } = inspection;
  const updates: Partial<MetaJson> = { ...detection.patch, ...extra };
  if (detection.baselines) updates._inputs = detection.baselines;
  return persistPhaseState(
    {
      metaPath: node.metaPath,
      current,
      config,
      structureHash: detection.structureHash,
      ...by,
    },
    extra._phaseState ?? detection.phaseState,
    updates,
  );
}

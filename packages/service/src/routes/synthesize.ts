/**
 * POST /synthesize: a manual trigger (#247; Decisions 251(a), 254,
 * 273(d), 275(a,c)). With a path: 404 when no `.meta/meta.json` exists;
 * otherwise change detection, persisted, then the owed-phase rule, and a
 * rejected meta has its rejection lifted. Without a path: the selection
 * function, its Tier 2 pass persisted and time-bounded, skipping metas a
 * sequence holds. Either way the meta is queued with origin `manual`. A
 * path a sequence holds answers `alreadyQueued` and persists nothing
 * (Decision 242).
 *
 * @module routes/synthesize
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { PhaseName } from '@karmaniverous/jeeves-meta-core';

import { capArg, MetaNotFound, MetaWatcherUnavailable } from '../api/errors.js';
import type { MetaHandlers } from '../api/handlerTypes.js';
import { SELECTION_BUDGET_MS } from '../constants.js';
import { buildMinimalNode } from '../discovery/buildMinimalNode.js';
import { acquireLock, releaseLock, resolveMetaDir } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import {
  derivePhaseState,
  isRejected,
  liftedPhaseState,
  resolvePhaseState,
} from '../phaseState/index.js';
import { readMetaJson } from '../readMetaJson.js';
import { inspectMeta, persistInspection } from '../scheduler/inspect.js';
import { selectNext } from '../scheduler/selectNext.js';
import type { MetaJson } from '../schema/index.js';
import type { RouteDeps } from './index.js';

/** What detection on a targeted meta found. */
interface Targeted {
  /** The meta as detected, or undefined when it could not be read. */
  meta?: MetaJson;
  owedPhase: PhaseName | null;
}

/**
 * Detect changes on a targeted meta and persist them, as Tier 2 does. A
 * meta stored as rejected is lifted with a fresh attempt count (architect
 * pending, `_error` and `_emptyBrief` cleared), so it owes the architect
 * (Decisions 244, 254, 275(c)), even when detection already lifted it and
 * kept the count. Nothing is persisted while another holder has the lock.
 */
async function detectTargeted(
  metaDir: string,
  deps: RouteDeps,
): Promise<Targeted> {
  const { config, watcher } = deps;
  const node = await buildMinimalNode(normalizePath(metaDir), watcher);
  const inspection = await inspectMeta(node, deps);
  const { rule, meta, current } = inspection;
  const stored = derivePhaseState(current);
  const lift = isRejected(current, stored)
    ? {
        _phaseState: liftedPhaseState(stored),
        _error: undefined,
        _emptyBrief: undefined,
      }
    : undefined;
  if (acquireLock(metaDir)) {
    try {
      await persistInspection(
        inspection,
        config,
        { caller: 'synthesize', logger: deps.logger },
        lift,
      );
      deps.cache.invalidate();
    } finally {
      releaseLock(metaDir);
    }
  }
  return lift
    ? { meta: { ...meta, ...lift }, owedPhase: 'architect' }
    : { meta, owedPhase: rule.owedPhase };
}

/**
 * The phase a meta owes by the rule over its stored state, or null when it
 * cannot be read. Reads only.
 */
async function storedOwedPhase(
  metaDir: string,
  deps: RouteDeps,
): Promise<PhaseName | null> {
  try {
    return resolvePhaseState(await readMetaJson(metaDir), deps.config)
      .owedPhase;
  } catch {
    return null;
  }
}

/**
 * The `synthesize` handler.
 *
 * @param deps - Route dependencies.
 * @returns The handler.
 */
export function createSynthesizeHandlers(
  deps: RouteDeps,
): Pick<MetaHandlers, 'synthesize'> {
  return {
    synthesize: async ({ body }) => {
      // The time bound counts from the request's start (Decision 275(a)).
      const deadline = Date.now() + SELECTION_BUDGET_MS;
      const { config, watcher, queue, cache, logger } = deps;

      if (body.path) {
        const targetPath = resolveMetaDir(body.path);
        // "A known meta" is a meta.json on disk (Decision 251(a)).
        if (!existsSync(join(targetPath, 'meta.json'))) {
          throw new MetaNotFound(capArg(body.path));
        }

        // A sequence holds it: persist nothing (Decisions 242, 250).
        if (queue.guard.has(targetPath)) {
          return {
            status: 202,
            body: {
              status: 'queued',
              path: targetPath,
              owedPhase: await storedOwedPhase(targetPath, deps),
              queuePosition: 0,
              alreadyQueued: true,
            },
          } as const;
        }

        let found: Targeted = { owedPhase: null };
        try {
          found = await detectTargeted(targetPath, deps);
        } catch (err) {
          // A malformed meta.json, the watcher unavailable, or a failed
          // write: queue it; its phase is resolved when it runs.
          logger.warn(
            { err, path: targetPath },
            'Change detection failed for a manual trigger; queued anyway',
          );
        }

        // Read, and owing nothing: fully fresh (a meta with no brief always
        // owes the architect, and a rejected one was lifted).
        const { meta, owedPhase } = found;
        if (owedPhase === null && meta) {
          return {
            status: 200,
            body: {
              status: 'skipped',
              path: targetPath,
              owedPhase: null,
              queuePosition: -1,
              alreadyQueued: false,
            },
          } as const;
        }

        const result = queue.enqueue(targetPath, 'manual');
        return {
          status: 202,
          body: {
            status: 'queued',
            path: targetPath,
            owedPhase,
            queuePosition: result.position,
            alreadyQueued: result.alreadyQueued,
          },
        } as const;
      }

      // No path: select as the scheduler does, persisting Tier 2's findings.
      let result;
      try {
        result = await cache.get(config, watcher);
      } catch {
        throw new MetaWatcherUnavailable('discover candidates');
      }
      const { winner, wrote } = await selectNext(
        result.entries,
        { config, watcher, logger },
        { deadline, isGuarded: (path) => queue.guard.has(path) },
      );
      if (wrote) cache.invalidate();
      if (!winner) {
        return {
          status: 200,
          body: {
            status: 'skipped',
            message: 'No stale metas found. Nothing to synthesize.',
          },
        } as const;
      }

      const enqueued = queue.enqueue(winner.node.metaPath, 'manual');
      return {
        status: 202,
        body: {
          status: 'queued',
          path: winner.node.metaPath,
          owedPhase: winner.owedPhase,
          queuePosition: enqueued.position,
          alreadyQueued: enqueued.alreadyQueued,
        },
      } as const;
    },
  };
}

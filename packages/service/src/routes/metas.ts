/**
 * GET /metas — list metas with optional filters.
 * GET /metas/:path — single meta detail.
 *
 * @module routes/metas
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { MetaResponse } from '@karmaniverous/jeeves-meta-core';

import { capArg, MetaNotFound, MetaWatcherUnavailable } from '../api/errors.js';
import type { MetaHandlers } from '../api/handlerTypes.js';
import {
  readArchiveFromDisk,
  readArchiveFromWatcher,
} from '../archive/readArchive.js';
import { computeSummary } from '../discovery/computeSummary.js';
import { getScopeFiles } from '../discovery/index.js';
import { findNode, listMetas } from '../discovery/index.js';
import { normalizePath } from '../normalizePath.js';
import { phaseStatus } from '../phaseState/index.js';
import { computeStalenessScore } from '../scheduling/index.js';
import { DEFAULT_EXCLUDE_FIELDS, type RouteDeps } from './index.js';

/**
 * The `listMetas` and `metaDetail` handlers.
 *
 * @param deps - Route dependencies.
 * @returns The handlers.
 */
export function createMetasHandlers(
  deps: RouteDeps,
): Pick<MetaHandlers, 'listMetas' | 'metaDetail'> {
  return {
    listMetas: async ({ query }) => {
      const { config, watcher } = deps;

      let result;
      try {
        result = await listMetas(config, watcher);
      } catch {
        throw new MetaWatcherUnavailable('list metas');
      }
      let entries = result.entries;

      // Apply filters
      const { pathPrefix, staleHours } = query;
      if (pathPrefix) {
        entries = entries.filter((e) => e.path.includes(pathPrefix));
      }
      if (query.hasError !== undefined) {
        entries = entries.filter((e) => e.hasError === query.hasError);
      }
      if (query.neverSynthesized !== undefined) {
        entries = entries.filter(
          (e) => (e.lastSynthesized === null) === query.neverSynthesized,
        );
      }
      if (query.locked !== undefined) {
        entries = entries.filter((e) => e.locked === query.locked);
      }
      if (query.disabled !== undefined) {
        entries = entries.filter((e) => e.disabled === query.disabled);
      }
      if (query.errorCode !== undefined) {
        entries = entries.filter(
          (e) => e.meta._error?.code === query.errorCode,
        );
      }
      if (typeof staleHours === 'number') {
        entries = entries.filter(
          (e) => e.stalenessSeconds >= staleHours * 3600,
        );
      }

      // Summary (computed from filtered entries)
      const summary = computeSummary(entries, config.depthWeight);

      // Field projection
      const fieldList = query.fields?.split(',');
      const defaultFields = [
        'path',
        'depth',
        'emphasis',
        'stalenessSeconds',
        'lastSynthesized',
        'hasError',
        'errorCode',
        'locked',
        'disabled',
        'architectTokens',
        'builderTokens',
        'criticTokens',
        'phaseState',
        'owedPhase',
      ];
      const projectedFields = fieldList ?? defaultFields;

      const metas = entries.map((e) => {
        // Stored phase state; owed phase from the rule (Decision 258).
        const { phaseState, owedPhase } = phaseStatus(e.meta, config);
        const full: Record<string, unknown> = {
          path: e.path,
          depth: e.depth,
          emphasis: e.emphasis,
          stalenessSeconds:
            e.stalenessSeconds === Infinity
              ? null
              : Math.round(e.stalenessSeconds),
          lastSynthesized: e.lastSynthesized,
          hasError: e.hasError,
          errorCode: e.meta._error?.code ?? null,
          locked: e.locked,
          disabled: e.disabled,
          architectTokens: e.architectTokens,
          builderTokens: e.builderTokens,
          criticTokens: e.criticTokens,
          phaseState,
          owedPhase,
        };
        const projected: Record<string, unknown> = {};
        for (const f of projectedFields) {
          if (f in full) projected[f] = full[f];
        }
        return projected;
      });

      return { status: 200, body: { summary, metas } };
    },

    metaDetail: async ({ params, query }) => {
      const { config, watcher } = deps;

      // Fastify decodes :path once (Decision 202).
      const targetPath = normalizePath(params.path);
      const result = await listMetas(config, watcher);
      const targetNode = findNode(result.tree, targetPath);

      if (!targetNode) {
        throw new MetaNotFound(capArg(targetPath));
      }

      const meta = JSON.parse(
        await readFile(join(targetNode.metaPath, 'meta.json'), 'utf8'),
      ) as Record<string, unknown>;

      // Field projection
      const fieldList = query.fields?.split(',');

      const projectMeta = (
        m: Record<string, unknown>,
      ): Record<string, unknown> => {
        if (fieldList) {
          const r: Record<string, unknown> = {};
          for (const f of fieldList) r[f] = m[f];
          return r;
        }
        const r: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(m)) {
          if (!DEFAULT_EXCLUDE_FIELDS.has(k)) r[k] = v;
        }
        return r;
      };

      // Compute scope
      const { scopeFiles, allFiles } = await getScopeFiles(targetNode, watcher);

      // Compute staleness
      const metaTyped = meta as Record<string, unknown> & {
        _generatedAt?: string;
        _depth?: number;
        _emphasis?: number;
      };
      const staleSeconds = metaTyped._generatedAt
        ? Math.round(
            (Date.now() - new Date(metaTyped._generatedAt).getTime()) / 1000,
          )
        : null;
      const score = computeStalenessScore(
        staleSeconds,
        metaTyped._depth ?? 0,
        metaTyped._emphasis ?? 1,
        config.depthWeight,
      );

      // Phase state
      const entry = result.entries.find(
        (e) => e.node.metaPath === targetNode.metaPath,
      );
      const status = entry ? phaseStatus(entry.meta, config) : null;
      const phaseState = status?.phaseState ?? null;
      const owedPhase = status?.owedPhase ?? null;

      const response: Record<string, unknown> = {
        path: targetNode.metaPath,
        meta: projectMeta(meta),
        scope: {
          ownedFiles: scopeFiles.length,
          childMetas: targetNode.children.length,
          totalFiles: allFiles.length,
        },
        staleness: {
          seconds: staleSeconds,
          score: Math.round(score * 100) / 100,
        },
        phaseState,
        owedPhase,
      };

      // Cross-refs status
      const crossRefsRaw = meta._crossRefs;
      if (Array.isArray(crossRefsRaw) && crossRefsRaw.length > 0) {
        response.crossRefs = await Promise.all(
          crossRefsRaw.map(async (refPath: unknown) => {
            const rp = String(refPath);
            const refMetaFile = join(rp, '.meta', 'meta.json');
            try {
              const refMeta = JSON.parse(
                await readFile(refMetaFile, 'utf8'),
              ) as Record<string, unknown>;
              return {
                path: rp,
                status: 'resolved',
                hasContent: Boolean(refMeta._content),
              };
            } catch {
              return { path: rp, status: 'missing' };
            }
          }),
        );
      }

      // Archive
      if (query.includeArchive) {
        const limit =
          typeof query.includeArchive === 'number'
            ? query.includeArchive
            : undefined;

        try {
          response.archive = await readArchiveFromWatcher(
            watcher,
            targetNode.metaPath,
            config.metaArchiveProperty ?? {},
            limit,
            projectMeta,
          );
        } catch {
          response.archive = await readArchiveFromDisk(
            targetNode.metaPath,
            limit,
            projectMeta,
          );
        }
      }

      return {
        status: 200,
        body: response as MetaResponse<'metaDetail'>,
      };
    },
  };
}

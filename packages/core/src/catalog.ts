/**
 * The jeeves-meta endpoint catalog (`META_CATALOG`, Decision 183): one
 * Zod-described entry per route, from which the service's routes and
 * validation, the OpenAPI document, the SDK client and the plugin's tools
 * are derived; plus the types inferred from it. Pure.
 *
 * @remarks
 * 13 entries, in the order of the deprecated `META_ENDPOINTS`. `status` and
 * `config` are jeeves' standard entries; `configApply` is meta's own
 * (jeeves' name, path and body, meta's response; Decision 203). Every entry
 * is `auth: 'none'` (Decision 192).
 *
 * @module catalog
 */

import {
  type CatalogInput,
  type ClientResponse,
  defineCatalog,
  standardEntries,
} from '@karmaniverous/jeeves/catalog';
import type { z } from 'zod';

import { metaHealthSchema } from './catalog/health.js';
import {
  metaDetailQuerySchema,
  metasQuerySchema,
  previewQuerySchema,
  seedBodySchema,
  synthesizeBodySchema,
  unlockBodySchema,
  updateBodySchema,
} from './catalog/requests.js';
import {
  configApplyResponseSchema,
  metaDetailResponseSchema,
  metasResponseSchema,
  seedResponseSchema,
  unlockResponseSchema,
  updateMetaResponseSchema,
} from './catalog/responses.js';
import { metaPathParamsSchema, route } from './catalog/route.js';
import {
  abortResponseSchema,
  previewResponseSchema,
  queueClearResponseSchema,
  queueResponseSchema,
  synthesizeResponseSchema,
} from './catalog/synthesisResponses.js';

const [statusEntry, configEntry, standardConfigApply] = standardEntries(
  'meta',
  { auth: { config: 'none' }, healthSchema: metaHealthSchema },
);

/** The jeeves-meta endpoint catalog. */
export const META_CATALOG = defineCatalog([
  statusEntry,
  {
    ...route('listMetas', 'GET', '/metas', 'read'),
    /** Filters, and the fields to return. */
    query: metasQuerySchema,
    /** The metas that pass, and counts over them. */
    response: metasResponseSchema,
  },
  {
    ...route('metaDetail', 'GET', '/metas/:path', 'read'),
    /** Which meta. */
    params: metaPathParamsSchema,
    /** Fields to return, and how much of the archive. */
    query: metaDetailQuerySchema,
    /** The meta and its state. */
    response: metaDetailResponseSchema,
  },
  {
    ...route('updateMeta', 'PATCH', '/metas/:path', 'write'),
    /** Which meta. */
    params: metaPathParamsSchema,
    /** Properties to set, or to remove with `null`. */
    body: updateBodySchema,
    /** The meta after the update. */
    response: updateMetaResponseSchema,
  },
  {
    ...route('synthesize', 'POST', '/synthesize', 'write'),
    /** Which meta; without a path, the one the scheduler would pick. */
    body: synthesizeBodySchema,
    /** Whether it was queued, and where. */
    response: synthesizeResponseSchema,
  },
  {
    ...route('abort', 'POST', '/synthesize/abort', 'destructive'),
    /** What was stopped, if anything ran. */
    response: abortResponseSchema,
  },
  {
    ...route('preview', 'GET', '/preview', 'read'),
    /** Which meta; without a path, the one the scheduler would pick. */
    query: previewQuerySchema,
    /** What a run would do, and why. */
    response: previewResponseSchema,
  },
  {
    ...route('seed', 'POST', '/seed', 'write'),
    /** Where to create the meta, and what to start it with. */
    body: seedBodySchema,
    /** The new meta. */
    response: seedResponseSchema,
  },
  {
    ...route('unlock', 'POST', '/unlock', 'destructive'),
    /** Which meta. */
    body: unlockBodySchema,
    /** Confirms the removal. */
    response: unlockResponseSchema,
  },
  configEntry,
  {
    ...route('configApply', 'POST', '/config/apply', 'write'),
    /** The patch, and whether it replaces the whole config. */
    body: standardConfigApply.body,
    /** Whether a restart is needed. Never the config, which may hold secrets. */
    response: configApplyResponseSchema,
  },
  {
    ...route('queue', 'GET', '/queue', 'read'),
    /** What runs, what waits, and what the scheduler could pick. */
    response: queueResponseSchema,
  },
  {
    ...route('queueClear', 'POST', '/queue/clear', 'destructive'),
    /** How many waiting metas were removed. */
    response: queueClearResponseSchema,
  },
]);

/** The jeeves-meta endpoint catalog's type. */
export type MetaCatalog = typeof META_CATALOG;

/** Name of a jeeves-meta catalog entry. */
export type MetaEntryName = MetaCatalog['entries'][number]['name'];

/** The catalog entry named `N`. */
export type MetaEntry<N extends MetaEntryName> = Extract<
  MetaCatalog['entries'][number],
  {
    /** The entry's name. */
    name: N;
  }
>;

/** Request input of entry `N` (params, query and body fields, flat). */
export type MetaInput<N extends MetaEntryName> = CatalogInput<MetaEntry<N>>;

/** Successful response body of entry `N`. */
export type MetaResponse<N extends MetaEntryName> = ClientResponse<
  MetaEntry<N>
>;

/** jeeves-meta's `health` block in `GET /status`. */
export type MetaHealth = z.output<typeof metaHealthSchema>;

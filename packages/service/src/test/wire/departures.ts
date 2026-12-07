/**
 * @module test/wire/departures
 * The closed list of approved wire departures from the 0.19.0 baseline
 * (spec 4.4.2, Decision 184): each departing scenario, what 0.19.0
 * answered, the status and code it answers now (or the 2xx body paths that
 * changed), and the spec item that allows the change. Pure data.
 */

/**
 * The spec item a departure falls under.
 *
 * - `error-body`: an error reply in Fastify's standard body (4.4.4).
 * - `validation`: a request that fails its catalog schema (4.4.3).
 * - `decode`: a `:path` decoded once (Decision 202).
 * - `readiness`: a route matched as ungated during start-up (Decision 199).
 * - `watcher`: `GET /metas` with the watcher down (Decision 216).
 * - `unknown-meta`: `POST /synthesize` for a path that is not a meta
 *   answers 404 (0.21.0 spec, #247; Decisions 225, 251(a)).
 * - `body`: a 2xx body that changed only at listed paths, each under the
 *   0.21.0 item that allows it ({@link BodyChange}; Decisions 270, 289).
 */
export type DepartureItem =
  | 'error-body'
  | 'validation'
  | 'decode'
  | 'readiness'
  | 'watcher'
  | 'unknown-meta'
  | 'body';

/**
 * The 0.21.0 item that allows a changed path in a 2xx body.
 *
 * - `owed-phase`: owed phases follow the owed-phase rule (Decisions
 *   284(b), 289).
 * - `error-code`: `GET /metas` items' `errorCode` (Decision 234).
 * - `input-status`: `/preview`'s `inputStatus` fields (Decision 259).
 * - `ranking`: the order of owed metas: failed metas last (Decision
 *   283(a)), then a staleness tie broken by meta path (#264, Decision 294).
 * - `archive`: `GET /metas/:path` archive entries are the snapshots read
 *   from disk, not the `meta-archive` rule's payloads (#233, Decision 267).
 * - `bookkeeping`: `_inputs` never appears in a body, and `_emptyBrief`
 *   not in `PATCH`'s (Decisions 257, 273(f), 279(b), 297).
 * - `config-defaults`: `GET /config` shows the new `phaseEnd` template and
 *   `emptyBriefRetries`; the replay's config pins `schedule` (Decision 270).
 *
 * A path may be listed under more than one item when several changed it.
 */
export type BodyChange =
  | 'owed-phase'
  | 'error-code'
  | 'input-status'
  | 'ranking'
  | 'archive'
  | 'bookkeeping'
  | 'config-defaults';

/** One approved departure. */
export interface WireDeparture {
  /** What 0.19.0 answered, and why. */
  before: string;
  /** The spec item that allows it. */
  item: DepartureItem;
  /** The status it answers now. */
  status: number;
  /** The `code` of the new error body (error statuses only). */
  code?: string;
  /**
   * A 2xx body that changed (`body`): the dotted paths whose values differ
   * from 0.19.0, by the item that allows each. `*` matches every array
   * index. Every other part of the body is unchanged.
   */
  changed?: Readonly<Partial<Record<BodyChange, readonly string[]>>>;
}

/** A 2xx body departure: same 200, only the `changed` paths differ. */
const body = (
  before: string,
  changed: Readonly<Partial<Record<BodyChange, readonly string[]>>>,
): WireDeparture => ({ before, item: 'body', status: 200, changed });

/** 0.19.0 retried `alpha-error`'s builder, which has no brief (#232). */
const retriedBuilder =
  "alpha-error (a failed builder with no _builder) owed 'builder', band 2";

/**
 * 0.19.0's automatic layer: `alpha-error` first (band 2), then the
 * architect-owing metas by staleness, ties in list order. 0.21.0 ranks
 * it last (failed, owing the architect) and the tied metas by path.
 */
const automaticOrder = `${retriedBuilder}, listed first; ties in list order`;

/** 0.19.0's `GET /metas` items had no `errorCode`. */
const noErrorCode = 'items without errorCode';
const errorCodes = ['metas.*.errorCode'];

/** 0.19.0's `inputStatus` had no edit or child-content fields. */
const noNewInputs = 'inputStatus without scopeEdited and childContentChanged';
const newInputStatus = [
  'inputStatus.scopeEdited',
  'inputStatus.childContentChanged',
];

/** 0.19.0 read archives through the watcher's `meta-archive` rule. */
const ruleArchive =
  'archive entries were the meta-archive rule payloads (meta_id, archived, archived_at)';
/** 0.19.0 passed `_inputs` through, as any unknown `meta.json` key. */
const inputsShown = '_inputs shown, as any unknown meta.json key';
/** The archive change, with `_inputs` gone from the meta. */
const archiveDetail = (before: string): WireDeparture =>
  body(`${ruleArchive}; ${before}`, {
    archive: ['archive'],
    bookkeeping: ['meta._inputs'],
  });

/** 0.19.0's config: the old `phaseEnd` default, no `emptyBriefRetries`. */
const configDefaults = body(
  'templates.phaseEnd without the declined clause; no emptyBriefRetries',
  { 'config-defaults': ['templates.phaseEnd', 'emptyBriefRetries'] },
);

/** A departure to Fastify's request-validation 400. */
const validation = (before: string): WireDeparture => ({
  before,
  item: 'validation',
  status: 400,
  code: 'FST_ERR_VALIDATION',
});

/** A departure to the standard body, same status, meta's code. */
const errorBody = (
  before: string,
  status: number,
  code: string,
): WireDeparture => ({ before, item: 'error-body', status, code });

const notReady = errorBody(
  "503 { status: 'starting', message }",
  503,
  'META_NOT_READY',
);
const malformed = '500 INTERNAL_ERROR with the Zod message';

/** Approved departures by scenario name. */
export const WIRE_DEPARTURES: Readonly<Partial<Record<string, WireDeparture>>> =
  {
    // jeeves 0.11.0 config handler: same status, standard body (T2).
    'configApply invalid config': errorBody(
      "400 { error: 'Config validation failed', issues } from jeeves 0.8",
      400,
      'JEEVES_CONFIG_INVALID',
    ),
    // Meta's own errors (4.4.4).
    'config invalid jsonpath': errorBody(
      '400 { error: <JSONPath parser message> } from jeeves 0.8',
      400,
      'META_INVALID_JSONPATH',
    ),
    'status not ready': {
      before: "503 { status: 'starting', message }",
      item: 'readiness',
      status: 200,
    },
    'listMetas not ready': notReady,
    'metaDetail unknown meta': errorBody(
      '404 NOT_FOUND',
      404,
      'META_NOT_FOUND',
    ),
    'updateMeta unknown meta': errorBody(
      '404 NOT_FOUND',
      404,
      'META_NOT_FOUND',
    ),
    'preview unknown meta': errorBody('404 NOT_FOUND', 404, 'META_NOT_FOUND'),
    'synthesize watcher unreachable': errorBody(
      '503 SERVICE_UNAVAILABLE',
      503,
      'META_WATCHER_UNAVAILABLE',
    ),
    'preview watcher unreachable': errorBody(
      '503 SERVICE_UNAVAILABLE',
      503,
      'META_WATCHER_UNAVAILABLE',
    ),
    'seed conflict': errorBody('409 CONFLICT', 409, 'META_ALREADY_EXISTS'),
    'unlock not locked': errorBody(
      '409 ALREADY_UNLOCKED',
      409,
      'META_NOT_LOCKED',
    ),
    // Catalog request validation (4.4.3).
    'listMetas malformed staleHours': validation(malformed),
    'metaDetail malformed includeArchive': validation(malformed),
    'synthesize malformed body': validation(malformed),
    'seed malformed body': validation(malformed),
    'unlock malformed body': validation(malformed),
    'updateMeta invalid body': validation('400 BAD_REQUEST'),
    'updateMeta engine key': validation('400 BAD_REQUEST'),
    'configApply empty body': validation('400 { error: <reason> }'),
    'configApply non-object patch': validation('400 { error: <reason> }'),
    'configApply non-boolean replace': validation('400 { error: <reason> }'),
    'configApply no body': validation('400 { error: <reason> }'),
    // Decisions 202, 199, 216.
    'metaDetail percent path': {
      before: '500 URI malformed: the handler decoded :path a second time',
      item: 'decode',
      status: 200,
    },
    'config jsonpath not ready': {
      before: '503 starting: the gate matched the raw URL, not the route',
      item: 'readiness',
      status: 200,
    },
    // The owed-phase rule: no brief owes the architect (Decisions 284(b), 289).
    status: body(`nextPhase: ${retriedBuilder}`, {
      'owed-phase': ['health.nextPhase'],
    }),
    // ...and the automatic layer is ranked failed-last, ties by path.
    'queue empty': body(automaticOrder, {
      'owed-phase': ['automatic'],
      ranking: ['automatic'],
    }),
    'queue pending and current': body(automaticOrder, {
      'owed-phase': ['automatic'],
      ranking: ['automatic'],
    }),
    // GET /metas items gain errorCode (Decision 234); alpha-error's owed
    // phase follows the rule there too (Decisions 258, 293).
    listMetas: body(`${noErrorCode}; ${retriedBuilder}`, {
      'error-code': errorCodes,
      'owed-phase': ['metas.2.owedPhase'],
    }),
    'listMetas pathPrefix': body(noErrorCode, { 'error-code': errorCodes }),
    'listMetas hasError': body(`${noErrorCode}; ${retriedBuilder}`, {
      'error-code': errorCodes,
      'owed-phase': ['metas.0.owedPhase'],
    }),
    'listMetas locked': body(noErrorCode, { 'error-code': errorCodes }),
    'listMetas disabled': body(noErrorCode, { 'error-code': errorCodes }),
    // /preview's inputStatus gains two fields (Decision 259).
    'preview targeted': body(noNewInputs, {
      'input-status': newInputStatus,
    }),
    'preview corpus-wide': body(noNewInputs, {
      'input-status': newInputStatus,
    }),
    // #233: archives from disk; bookkeeping fields hidden (Decision 297).
    'metaDetail archive': archiveDetail(inputsShown),
    'metaDetail archive limit': archiveDetail(inputsShown),
    'metaDetail archive fields': archiveDetail(
      `${inputsShown} when fields= named it; entries {} (no such payload keys)`,
    ),
    'updateMeta bookkeeping': body(`${inputsShown}, and _emptyBrief`, {
      bookkeeping: ['meta._emptyBrief', 'meta._inputs'],
    }),
    // GET /config's new defaults (Decisions 234, 241, 270).
    config: configDefaults,
    'config not ready': configDefaults,
    // #247: a path that is not a meta is not queued (Decision 225).
    'synthesize unknown meta': {
      before: "202 { status: 'queued', owedPhase: null }",
      item: 'unknown-meta',
      status: 404,
      code: 'META_NOT_FOUND',
    },
    'listMetas watcher unreachable': {
      before: '500 INTERNAL_ERROR with the raw cause',
      item: 'watcher',
      status: 503,
      code: 'META_WATCHER_UNAVAILABLE',
    },
  };

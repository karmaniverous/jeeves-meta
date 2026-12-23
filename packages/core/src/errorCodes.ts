/**
 * The client's half of the jeeves-meta error contract (spec 4.4.4, #243):
 * every `META_*` code a meta error body can carry (`META_ERROR_CODES`) and
 * the HTTP status each is sent with (`META_ERROR_STATUS`). The body itself
 * is Fastify's standard error body (`errorBodySchema` from
 * `@karmaniverous/jeeves/catalog`). Pure data.
 *
 * @module errorCodes
 */

/**
 * Every `META_*` code a non-2xx jeeves-meta response can carry. The body is
 * `{ statusCode, code?, error, message }`; other codes come from jeeves
 * (`JEEVES_*`) and Fastify (`FST_ERR_*`), and an unexpected failure is a
 * 500 with no `code`. No meta error sends `Retry-After`.
 *
 * {@link META_ERROR_STATUS} says when each is sent.
 */
export const META_ERROR_CODES = [
  'META_INVALID_JSONPATH',
  'META_NOT_FOUND',
  'META_ALREADY_EXISTS',
  'META_NOT_LOCKED',
  'META_CONFIG_UNAVAILABLE',
  'META_WATCHER_UNAVAILABLE',
  'META_NOT_READY',
] as const;

/** A `META_*` error code. */
export type MetaErrorCode = (typeof META_ERROR_CODES)[number];

/** The HTTP status each `META_*` code is sent with (one per code). */
export const META_ERROR_STATUS = {
  /** `GET /config?path=` with a JSONPath that cannot be evaluated. */
  META_INVALID_JSONPATH: 400,
  /**
   * No meta at the path given to `metaDetail`, `updateMeta`, `synthesize` or
   * `preview`.
   */
  META_NOT_FOUND: 404,
  /** `seed` where a `.meta/` already exists. */
  META_ALREADY_EXISTS: 409,
  /** `unlock` where there is no lock file. */
  META_NOT_LOCKED: 409,
  /** `configApply` with no runtime config path. */
  META_CONFIG_UNAVAILABLE: 500,
  /**
   * `listMetas`, `preview` or `synthesize` could not reach the watcher; retry
   * later.
   */
  META_WATCHER_UNAVAILABLE: 503,
  /** The service is still starting; retry shortly. */
  META_NOT_READY: 503,
} as const satisfies Readonly<Record<MetaErrorCode, number>>;

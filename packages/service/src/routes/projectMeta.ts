/**
 * The meta projections of the API bodies: which `meta.json` keys
 * `GET /metas/:path` (meta and archive entries) and `PATCH /metas/:path`
 * show. Pure (Decisions 257, 267, 273(f), 279(b)).
 *
 * @module routes/projectMeta
 */

/** Large generated fields, left out unless named in `fields=`. */
const LARGE_FIELDS: ReadonlySet<string> = new Set([
  '_architect',
  '_builder',
  '_critic',
  '_content',
  '_feedback',
]);

/** Engine bookkeeping: never in a body, even when named in `fields=`. */
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(['_inputs']);

/** Shown by `GET /metas/:path` only, never by `PATCH /metas/:path`. */
const DETAIL_ONLY_FIELDS: ReadonlySet<string> = new Set(['_emptyBrief']);

/** The meta without the keys `drop` names. */
function omit(
  meta: Record<string, unknown>,
  drop: (key: string) => boolean,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(meta).filter(([k]) => !drop(k)));
}

/**
 * Project a meta (or an archive snapshot) for `GET /metas/:path`: the
 * `fields=` list when given, else every key but the large ones; engine
 * bookkeeping (`_inputs`) never.
 *
 * @param meta - The `meta.json` content or an archive snapshot.
 * @param fields - The `fields=` list, if any.
 * @returns The projected meta.
 */
export function projectDetailMeta(
  meta: Record<string, unknown>,
  fields?: readonly string[],
): Record<string, unknown> {
  if (!fields) {
    return omit(meta, (k) => LARGE_FIELDS.has(k) || HIDDEN_FIELDS.has(k));
  }
  const projected: Record<string, unknown> = {};
  for (const f of fields) if (!HIDDEN_FIELDS.has(f)) projected[f] = meta[f];
  return projected;
}

/**
 * Project an updated meta for `PATCH /metas/:path`: every key but the
 * large ones, engine bookkeeping and the detail-only `_emptyBrief`.
 *
 * @param meta - The written `meta.json` content.
 * @returns The projected meta.
 */
export function projectUpdatedMeta(
  meta: Record<string, unknown>,
): Record<string, unknown> {
  return omit(
    meta,
    (k) =>
      LARGE_FIELDS.has(k) || HIDDEN_FIELDS.has(k) || DETAIL_ONLY_FIELDS.has(k),
  );
}

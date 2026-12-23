---
title: Tools Reference
---

# Tools Reference

All tools delegate to the jeeves-meta HTTP service. The plugin registers 12 tools: 4 standard (produced by `createPluginToolset()`) and 8 custom.

## Standard Tools

### meta_status

Service health, version, and uptime. Probes the service's `GET /status` endpoint.

### meta_config

Query the running service configuration with optional JSONPath filtering. Delegates to `GET /config`.

**Parameters:**

- `path` (string, optional) — JSONPath expression (e.g. `$.schedule`)

### meta_config_apply

Apply a configuration patch to the running service. Delegates to `POST /config/apply`.

**Parameters:**

- `config` (object, required) — config patch to apply

### meta_service

Manage the system service lifecycle. Delegates to platform-aware service manager (NSSM/systemd/launchd).

**Parameters:**

- `action` (string, required) — one of `install`, `uninstall`, `start`, `stop`, `restart`, `status`

## Custom Tools

## meta_list

List metas with summary stats and per-meta projection.

**Parameters:**

- `pathPrefix` (string, optional) — only metas in this directory or below it. Give the full path, as `meta_list` returns paths (e.g. `j:/domains/github`): case matters, the drive letter's too, folder names are matched whole, so `j:/domains/git` leaves out `j:/domains/github`, and part of a path (`github/`) matches nothing
- `filter` (object, optional) — structured filter: `hasError`, `staleHours`, `neverSynthesized`, `locked`, `disabled`, `errorCode` (an exact `_error.code`: `EMPTY_BRIEF_REJECTED` for rejected metas, `EMPTY_BRIEF` for those still retrying)
- `fields` (string[], optional) — fields to include per meta

**Response:** `{ summary, metas }`. Each meta includes `errorCode`, the code of its last error, or `null`.

## meta_detail

Full detail for a single meta with optional archive history.

**Parameters:**

- `path` (string, required) — `.meta/` or owner directory path
- `fields` (string[], optional) — fields to include
- `includeArchive` (boolean | number, optional) — false, true (all), or N most recent

**Response:** `{ path, meta, scope, staleness, crossRefs?, archive? }`

When the meta has `_crossRefs`, the response includes a `crossRefs` status array:

```json
{
  "crossRefs": [
    { "path": "j:/some/path", "status": "resolved", "hasContent": true },
    { "path": "j:/missing", "status": "missing" }
  ]
}
```

## meta_preview

Forecast: show what the next synthesis of a meta would run and with which inputs, without saving anything. It runs change detection and the owed-phase rule in memory, so it can differ from `meta_list`, `meta_detail` and `meta_queue` only by changes the scheduler has not detected yet, which `inputStatus` and `architectInvalidators` name. Without a path it previews the meta the scheduler would pick next.

**Parameters:**

- `path` (string, optional) — specific path, or omit for the meta the scheduler would pick next

**Response:** `{ path, staleness, architectWillRun, architectReason, scope, estimatedTokens, owedPhase, priorityBand, phaseState, inputStatus, architectInvalidators }`

The `scope` object includes:

- `ownedFiles` (number) — total scope file count
- `childMetas` (number) — direct child meta count
- `deltaFiles` (array) — files modified since the builder last started (every scope file for a meta never built), capped at `previewDeltaFilesCap`
- `deltaCount` (number) — total delta file count before cap
- `deltaFilesTruncated` (boolean) — true when `deltaCount > previewDeltaFilesCap` (some delta files omitted from `deltaFiles`)

## meta_trigger

Enqueue synthesis for a specific meta or the meta the scheduler would pick next. The queued meta runs a full cycle: every phase it owes, back to back, until it is fully fresh, a phase fails or the builder declines. `owedPhase` names the first of them.

**Parameters:**

- `path` (string, optional) — specific path, or omit for the scheduler's next pick

A path with no `.meta/meta.json` fails with `META_NOT_FOUND` (404) and queues nothing. A meta rejected for repeated empty architect briefs is lifted by the trigger: its error is cleared and it is queued with `owedPhase: "architect"`. A path whose sequence is already running answers `alreadyQueued: true` and changes nothing.

**Response (path-targeted):** `{ status: "queued"|"skipped", path, owedPhase, queuePosition, alreadyQueued }` **Response (corpus-wide):** `{ status: "queued", path, owedPhase, queuePosition, alreadyQueued }`, or `{ status: "skipped", message }` when nothing is stale. Fails with `META_WATCHER_UNAVAILABLE` (503) when the watcher is unreachable.

## meta_seed

Create a `.meta/` directory with a skeleton `meta.json` for a new entity path.

**Parameters:**

- `path` (string, required) — owner directory path
- `crossRefs` (string, optional) — JSON array of cross-ref owner paths (e.g. `'["j:/path/a","j:/path/b"]'`). Written as `_crossRefs` in the initial `meta.json`.
- `steer` (string, optional) — steering prompt written as `_steer` in the initial `meta.json`

**Response:** `{ status: "created", path, metaDir, _id }` (201), or `HTTP 409` with code `META_ALREADY_EXISTS` if a `.meta/` exists.

## meta_unlock

Remove a stale `.lock` file from a meta entity that is stuck.

**Parameters:**

- `path` (string, required) — `.meta/` or owner directory path

**Response:** `{ status: "unlocked", path }`, or `HTTP 409` with code `META_NOT_LOCKED` if there is no lock.

## meta_queue

Queue management: list pending items, clear the queue, or abort current synthesis.

**Parameters:**

- `action` (string, required) — one of `list`, `clear`, `abort`
  - `list` — show current queue state (current with phase, pending entries, automatic candidates)
  - `clear` — remove all pending queue entries
  - `abort` — stop the running sequence: a running phase is recorded failed (`ABORT`) and retried later; between phases nothing is marked failed and `phase` names the phase that would have run next

**Response (list):** `{ current, pending, automatic }` **Response (clear):** `{ cleared: <count> }` **Response (abort):** `{ status: "aborted", path, phase }`, or `{ status: "idle" }` if nothing is running

## meta_update

Update user-settable reserved properties on a meta entity. Delegates to `PATCH /metas/:path`.

**Parameters:**

- `path` (string, required) — `.meta/` or owner directory path
- `updates` (object, required) — properties to set. Supported: `_steer`, `_emphasis`, `_depth`, `_crossRefs`, `_disabled`. Set a value to `null` to remove the property.

**Response:** `{ path, meta }` — the updated meta with large generated fields (`_architect`, `_builder`, `_critic`, `_content`, `_feedback`) excluded.

Engine-managed properties (tokens, timestamps, errors, synthesis output) are rejected. Unknown keys fail validation (`HTTP 400`, `FST_ERR_VALIDATION`). Missing meta paths return `HTTP 404` with `META_NOT_FOUND`.

## Errors

A failed custom tool returns `Error: HTTP <status>: <body>`, where the body is the service's standard error body `{ statusCode, code?, error, message }`; branch on `code` (see the [service README](../../service/README.md#errors) for every code). An unreachable service returns connection guidance instead; a timeout or anything else reads `Error: <message>`.

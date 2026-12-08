---
title: Migrating to 0.21
---

# Migrating to jeeves-meta 0.21

Service 0.21.0 runs a full synthesis cycle per tick and per manual trigger, and detects changes against what each synthesis phase last ran with, rather than against `_generatedAt` and the latest archive. This guide lists the upgrade steps, what an operator sees change, and what to review.

## Upgrade steps

Do these when you upgrade. The first two are required.

1. **Disable synthesis of the report channel's archive** (required, [#241](https://github.com/karmaniverous/jeeves-meta/issues/241)). If progress reports go to a channel (`reportTarget`, or `reportChannel` alone) whose message archive is indexed, and a meta covers that archive, the service synthesizes its own progress log at full token cost. With a full cycle per tick that cost arrives three phases at a time. Use a dedicated report channel, then follow the plugin SKILL's procedure (Progress Reporting): disable every meta under the channel's archive (`meta_update` with `_disabled: true`; `_disabled` is not inherited), seed and disable the channel's own meta if it has none, and keep `autoSeed` rules from seeding inside the archive.
2. **Remove archive snapshots from the watcher index** (required): see [below](#remove-archive-snapshots-from-the-watcher-index).
3. **Review `schedule`**: an explicit `*/30 * * * *` now runs a full cycle every 30 minutes. See [The default schedule is hourly](#the-default-schedule-is-hourly).
4. **Review `skipUnchanged: false`**, which now rebuilds continuously. See [`skipUnchanged: false` now has an effect](#skipunchanged-false-now-has-an-effect).
5. **Remove `metaArchiveProperty`** before 4.0.0, which removes the key.
6. Optionally set `defaultSteer` and `emptyBriefRetries`.

## A full cycle per tick and per trigger

Each scheduler tick picks one meta and runs every phase it owes back to back, until it is fully fresh ([#257](https://github.com/karmaniverous/jeeves-meta/issues/257)): two phases when the architect does not run, three when it does. 0.20 ran one phase per tick, so a meta took up to three ticks, and stayed half-synthesized between them. A manual trigger (`meta_trigger`, CLI `synthesize`, `POST /synthesize`) runs the same full cycle; its `owedPhase` names the first phase.

- The sequence stops at the first failure; later phases are left as they are, and the failed phase alone is retried on a later tick. It also stops when the builder declines, when the operator aborts, and when a scheduled meta is set `_disabled` while it runs (a manual trigger runs a `_disabled` meta to the end).
- Each phase runs at most once per sequence, so a meta that completes its cycle and reaches `architectEvery` re-runs its architect on a later tick, not in the same one.
- A `PATCH` or a hot-reloaded config key applies from the sequence's next phase.
- A restart mid-sequence does not resume it: each finished phase is saved, and the half-finished meta is picked first.
- `GET /status` reports `serviceState: synthesizing` for the whole sequence, and `GET /queue`'s `current` stays set: its `phase` is the running phase, or between phases the phase owed next. `POST /synthesize` for a meta whose sequence is running answers `alreadyQueued: true`.
- Progress reports are still sent per phase.
- A meta picked by the scheduler that owes no phase when it runs (a bug) is logged at `warn` and left out of the next tick's selection.
- A meta whose scope has become empty (no files, children or cross-refs) is settled, every phase `fresh`, even when it has `_content`, which is kept. 0.20 settled only metas that had never been synthesized.
- A meta whose `.meta/.lock` another process holds is skipped at `info`, and picked again on a later tick. A lock the service itself holds for a moment (change detection) is waited for, up to 10 seconds; if it is still held then, the sequence ends at `info` too. The sequence writes `meta.json` only while it holds the lock itself.

The default schedule is hourly, so a busy instance completes about 24 cycles a day, roughly 0.20's phase throughput at every 30 minutes.

## The tick: auto-seed first, then one catch-up

Auto-seed now runs first on every tick, even while a sequence runs ([#231](https://github.com/karmaniverous/jeeves-meta/issues/231)), and queues one newly seeded meta at once; further new metas are picked by later ticks. A seed resets backoff to 1×. A tick that fires while a sequence is running only auto-seeds, then skips without counting towards backoff; when the sequence ends, one catch-up tick runs, so a sequence longer than the schedule interval costs no tick. A tick skipped only because of its own seed arms no catch-up, so a large seed is not drained back to back.

## Abort and shutdown

`POST /synthesize/abort` (`meta_queue` with action `abort`, CLI `abort`) now stops the whole sequence. A phase that is running is recorded `failed` with `_error.code` `ABORT` and retried on a later tick, as before; an abort between phases stops the sequence, marks nothing failed, and answers with the phase that would have run next. The abort no longer writes `meta.json` or removes the `.lock` itself: the sequence records the aborted phase and releases its lock.

On SIGTERM or SIGINT the service stops the scheduler, drops queued entries, aborts the running sequence, waits up to 10 seconds for it to record the aborted phase, and exits. The aborted phase is retried after the restart.

## `stats` count cycles

`GET /status` `stats.totalSyntheses` now counts completed cycles (a critic success, or a declined build), not executed phases, and `lastCycleDurationMs` and `lastCycleAt` describe the last sequence that completed a cycle, from its start (its checks included) to its end. `totalErrors` and `totalTokens` still count phases. Dashboards or alerts built on `totalSyntheses` see it grow two to three times more slowly.

## Roll-out and quiet intervals

0.21 processes one meta per tick, so the changes below roll out gradually by design. At the hourly default each takes about one hour per affected meta (280 metas: about 12 days), and longer when other work competes for the ticks:

- the one-time wave of pre-0.21 rollup rebuilds ([below](#pre-021-rollups-rebuild-once));
- setting or changing `defaultSteer` ([below](#defaultsteer));
- a large `autoSeed` pass: one new meta is queued by the tick that seeds it, the rest as later ticks pick them.

Adaptive backoff is unchanged: a tick that finds nothing to do doubles the interval, up to 4×, and any successful phase or a seed resets it. At the hourly default, a quiet instance checks for work at least every 4 hours (every 2 hours at `*/30`). A manual trigger runs at once regardless.

## Edits are detected

A meta's builder now re-runs when one of its **own** scope files is edited after the builder last started or the architect last attempted, whichever is later. "Own" excludes child metas' subtrees and the children's `meta.json` files, so an edit rebuilds the nearest meta that owns the file, and its parent rebuilds only once the child's `_content` changes. Changes propagate upward one level per rebuild.

**Most edits made before the upgrade are not detected.** In 0.20 the scheduler bumped `_generatedAt` on every quiet Tier 2 scan, and 0.21 starts each existing meta's record from its `_generatedAt` when it first scans it. To rebuild a meta you know was edited before the upgrade, trigger it (`meta_trigger`, or `POST /synthesize` with its path).

## Child and cross-ref changes rebuild

A change to a child's or a cross-referenced meta's `_content` re-runs the builder of the meta that uses it ([#171](https://github.com/karmaniverous/jeeves-meta/issues/171)). A child's bookkeeping writes (`_generatedAt`, phase state) change nothing. Adding, removing or deleting a child or cross-ref counts as a change. Metas that refer to each other may rebuild in turn; one meta runs per tick, so this cannot take over the scheduler.

## Pre-0.21 rollups rebuild once

The first time the scheduler scans a meta built before 0.21, it records a baseline and invalidates nothing, with one exception: a child or cross-ref that changed after the meta was last built (judged by its latest archive's `_archivedAt`, else its `_generatedAt`) counts as changed, so that meta rebuilds once. Expect a one-time wave of rollup rebuilds after the upgrade, one meta per tick.

## Steer changes no longer loop

A `_steer` or `_crossRefs` change is compared with what the architect last ran with, not with the latest archive, which is written only when a full cycle completes. Repeated `POST /synthesize` calls no longer re-run the architect for the same change ([#258](https://github.com/karmaniverous/jeeves-meta/issues/258)).

## `skipUnchanged: false` now has an effect

In 0.20 `skipUnchanged: false` did nothing. In 0.21 it re-runs a built meta's builder every time the scheduler's Tier 2 pass reaches it, even when nothing changed, so the scheduler always finds work and its backoff never engages. Check your configuration: unless you want continuous rebuilds, remove the key or set it to `true` (the default).

## `defaultSteer`

The new optional service config key `defaultSteer` sets a steering prompt for every meta without a `_steer` of its own ([#214](https://github.com/karmaniverous/jeeves-meta/issues/214)). A meta's own `_steer` always wins. It hot-reloads.

Setting, changing or removing it re-runs the architect of every meta it applies to, as the scheduler's Tier 2 pass reaches each one: about one meta per tick. At an hourly schedule, 280 affected metas take about 12 days. This is by design: it spreads the cost instead of starting every architect at once.

## The default schedule is hourly

The default `schedule` changes from `*/30 * * * *` to `0 * * * *` (hourly). An instance that does not set `schedule` gets the new cadence on upgrade; a configured `schedule` is unchanged. Review an explicit `"schedule": "*/30 * * * *"`: configs generated by jeeves-tools carry one until [jeeves-tools#265](https://github.com/karmaniverous/jeeves-tools/issues/265) ships. Remove it to take the hourly default.

## `emptyBriefRetries`

The new service config key `emptyBriefRetries` (default 3, hot-reloadable) sets how many consecutive empty architect briefs a meta may return before it is rejected.

## Empty architect briefs are retried, then rejected

An empty or whitespace-only architect output is no longer stored as `_builder`, and the builder never runs on one ([#232](https://github.com/karmaniverous/jeeves-meta/issues/232), [#254](https://github.com/karmaniverous/jeeves-meta/issues/254)). The architect fails with `_error.code` `EMPTY_BRIEF`, and `_emptyBrief` records the consecutive count, the output's length and the tokens used (the message states the same). The architect is retried on later ticks. When the count reaches `emptyBriefRetries` the meta is **rejected**: `_error.code` becomes `EMPTY_BRIEF_REJECTED`, it owes nothing, and it is not retried until change detection finds an own-file edit, an architect input change (structure, effective steer, `_crossRefs`) or a child or cross-ref `_content` change, or an operator triggers it. A non-empty brief removes `_emptyBrief`.

List rejected metas with `GET /metas?errorCode=EMPTY_BRIEF_REJECTED` (`meta_list` with `filter: { errorCode: "EMPTY_BRIEF_REJECTED" }`), and those still retrying with `EMPTY_BRIEF`. A rejected meta counts as failed in `/status`. The output length and tokens tell a thin source (a short output) from a meta whose good input still produced nothing.

## A session that leaves no output fails `NO_OUTPUT`

A phase session that ends with no output file and no assistant text now fails with `_error.code` `NO_OUTPUT`, where 0.20 handed the phase an empty output. It is retried normally and does not count as an empty brief.

## The executor waits for a yielded session

A session whose last assistant message calls `sessions_yield` is waiting for a sub-agent and writes its output after it resumes. The executor now keeps polling for the output file until its safety valve (the gateway's run timeout plus 60 s, else 1 hour) instead of reading the session early ([#213](https://github.com/karmaniverous/jeeves-meta/issues/213)). A session the gateway killed is not waited for. A session that reports no token count (a yielded one may not) leaves the phase's `_<phase>Tokens` and its average unchanged.

When builder output fails to parse, the service logs at `warn` the first 500 characters of the raw output and whether the session called `sessions_spawn` or `sessions_yield`.

## The builder may decline

When the brief is unchanged since its last build and its inputs bring no significant change, the builder may answer `{ "_unchanged": true, "reason": "…" }` instead of rewriting `_content`. A decline keeps `_content` and the builder's other fields, sets the builder and the critic `fresh`, counts the cycle (`_synthesisCount`) and takes no archive snapshot; nothing that refers to the meta rebuilds, which is how metas that refer to each other settle. An output of exactly `ANNOUNCE_SKIP` is read the same way. 0.20 treated `ANNOUNCE_SKIP` as a skip that left the critic `pending`.

A decline is allowed only when `_content` exists and the brief is the one the last build ran with; a meta built before 0.21 cannot decline until its next build. Any other decline fails the builder with `INVALID_DECLINE`. The default `phaseEnd` progress report says when a build was declined, with the reason; custom templates can use the new `declined` and `reason` fields.

## Token averages

`_architectTokensAvg`, `_builderTokensAvg` and `_criticTokensAvg` are now maintained: each successful phase with a known token count updates its average ([#172](https://github.com/karmaniverous/jeeves-meta/issues/172)). `/preview`'s cost estimate already preferred them.

## A meta without a brief owes the architect

A meta whose `_builder` is missing or holds only whitespace (an empty brief stored by an earlier version, [#232](https://github.com/karmaniverous/jeeves-meta/issues/232)) now owes the architect, whatever its phase state. 0.20 retried its builder, which had no brief to build from. `GET /status` (`nextPhase`), `GET /queue`, `GET /metas` and `GET /metas/:path` (`owedPhase`) report the architect for such a meta.

## Status surfaces agree

`GET /metas` and `GET /metas/:path` now take `owedPhase` from the same owed-phase rule as `GET /status` and `GET /queue`, so the four report the same owed phase for the same meta ([#248](https://github.com/karmaniverous/jeeves-meta/issues/248)). `phaseState` still shows the stored state: a failed phase reads `failed` there, while `owedPhase` names the phase that will be retried. `GET /status` answers from the last meta list without waiting for a refresh, so for one call after a write it can trail the others. `GET /preview` is a forecast: it also applies changes not yet detected, and names them. Its `phaseState` is the forecast's: a failed phase that will be retried reads `pending` there, where 0.20 showed `failed`.

## Failing metas rank last

A meta whose last run failed (it still has an `_error`) now ranks after every meta that did not, whatever its phase, so one failing meta can no longer hold the scheduler on every tick. Metas tied on staleness rank by path. `GET /status` (`nextPhase`), `GET /queue` (`automatic`) and the scheduler use the same order.

## `errorCode` on `GET /metas`

Each `GET /metas` item gains `errorCode`: the meta's `_error.code`, or `null`. It is a default field, so a client that compares items field by field sees one more. The query gains an exact-match `errorCode` filter (`GET /metas?errorCode=<code>`).

## `POST /synthesize` for an unknown path answers 404

`POST /synthesize` with a path that has no `.meta/meta.json` now answers 404 `META_NOT_FOUND` and queues nothing ([#247](https://github.com/karmaniverous/jeeves-meta/issues/247)). 0.20 answered 202 `queued` with `owedPhase: null`. A path whose `meta.json` exists but cannot be parsed is still queued. Check any script or automation that triggers paths it has not seeded.

`POST /synthesize` with a path now saves what change detection finds before it answers, as the scheduler's Tier 2 pass does (the invalidated phase state, and a baseline for a meta that has none). A meta rejected for repeated empty briefs is lifted by a manual trigger: its error is cleared and it is queued with `owedPhase: architect`. Without a path, it selects the next meta as the scheduler does, change detection included. A path whose sequence is running answers `alreadyQueued: true` and saves nothing; change detection, with or without a path, skips the metas a sequence holds.

## `/preview` reports edits and child changes

`GET /preview`'s `inputStatus` gains two flags: `scopeEdited` (one of the meta's own scope files was edited since its builder last started or its architect last ran, whichever is later) and `childContentChanged` (a child's `_content` changed since the last build).

## Archives are read from disk; `metaArchiveProperty` is deprecated

The service no longer registers the `meta-archive` watcher rule ([#233](https://github.com/karmaniverous/jeeves-meta/issues/233)). The watcher replaces the service's whole rule set when it registers, so the old rule leaves a running watcher once 0.21 starts; nothing has to be unregistered.

`GET /metas/:path?includeArchive` (`meta_detail` with `includeArchive`) reads archive snapshots from disk, whatever the watcher holds. Each entry is now the snapshot itself, projected like the meta: the same field names (`_id`, `_archivedAt`, `_generatedAt`, ...), the same large fields left out, and `fields=` applies to it. The watcher payload keys of 0.20 (`meta_id`, `archived`, `archived_at`, and the `metaArchiveProperty` keys) are gone: a client reading them switches to `_id` and `_archivedAt`.

`metaArchiveProperty` is optional and ignored. A config that still sets it loads, logs one deprecation warning, and `GET /config` still echoes it. 4.0.0 removes the key: remove it from your config now.

## Remove archive snapshots from the watcher index

Dropping the rule does not stop the watcher indexing archive snapshots: the watcher indexes every file under its watch paths whether or not a rule matches it, so the snapshots stay in search results, now untagged. Do both steps:

1. **Ignore them.** Append `**/.meta/archive/**` to the watcher's existing `watch.ignored` list. If `watch.ignored` is unset, set it to the defaults plus the new entry, since setting the list replaces the default: `["**/node_modules/**", "**/.git/**", "**/.jeeves-watcher/**", "**/.meta/archive/**"]` (the watcher's default and the `init` template's two entries, then archives). Apply the change to the watcher.
2. **Remove the existing points.** Run `watcher_reindex` with scope `prune`, which removes the points of files outside the watch scope, ignored ones included. If prune is too slow on a large corpus, delete the points instead with a path filter on `.meta/archive/` through the watcher's points-delete endpoint.

Regenerating the watcher config with jeeves-tools before [jeeves-tools#265](https://github.com/karmaniverous/jeeves-tools/issues/265) ships writes the old `ignored` list and undoes step 1; check `watch.ignored` after any regeneration, and repeat both steps if the entry is gone.

## A `PATCH` during a synthesis survives

Each phase write now merges its results onto `meta.json` as it is when the phase ends, not as it was when the phase started, so a `PATCH /metas/:path` (or `meta_update`) made while a phase runs is kept. 0.20 overwrote it with the copy the phase had read. Each write also logs, at `debug`, which step wrote it, the `_generatedAt` on disk and in memory, and whether `_content` changed; at `info` when `meta.json` changed while the phase ran ([#212](https://github.com/karmaniverous/jeeves-meta/issues/212) diagnostics).

## New `meta.json` fields

`_inputs` (what each phase last ran with, as hashes and start times) and `_emptyBrief` (consecutive empty architect briefs) are engine-managed. Do not edit them; `PATCH /metas/:path` rejects them. `_inputs` never appears in an API body, even when `fields=` names it, nor in archive entries. `_emptyBrief` appears in `GET /metas/:path` only, not in the `PATCH /metas/:path` reply.

## Reply changes from 0.19.0

The service's replay test checks every route against what 0.19.0 sent. These are all of 0.21's departures, each described above; the full cycle, the tick, abort and `stats` change no replayed reply:

- `POST /synthesize` with an unknown path: 404 `META_NOT_FOUND`, not 202.
- `GET /metas` items: a new `errorCode` field.
- Owed phases from the owed-phase rule: a meta without a brief owes the architect in `GET /status` (`health.nextPhase`), `GET /queue` (`automatic`) and `GET /metas` (that meta's `owedPhase`, also under `hasError=true`).
- Ranking: `GET /queue`'s `automatic` layer puts failing metas last and breaks staleness ties by path.
- `GET /preview`: `inputStatus` gains `scopeEdited` and `childContentChanged`.
- `GET /config`: the default `templates.phaseEnd` gains its `declined` clause, and `emptyBriefRetries` appears (3 by default). `schedule` shows the new hourly default only where the config does not set it.
- `GET /metas/:path` archive entries: the snapshots read from disk.
- Bookkeeping fields: `_inputs` is gone from `GET /metas/:path` and from the `PATCH /metas/:path` reply, and `_emptyBrief` from the `PATCH` reply. `GET /metas/:path` shows `_emptyBrief`, as it already showed any `meta.json` key 0.20 did not hide.

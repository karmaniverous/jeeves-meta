---
title: Migrating to 0.21
---

# Migrating to jeeves-meta 0.21

Service 0.21.0 detects changes against what each synthesis phase last ran with, rather than against `_generatedAt` and the latest archive. This guide lists what an operator sees change and what to review.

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

`POST /synthesize` with a path now saves what change detection finds before it answers, as the scheduler's Tier 2 pass does (the invalidated phase state, and a baseline for a meta that has none). A meta rejected for repeated empty briefs is lifted by a manual trigger: its error is cleared and it is queued with `owedPhase: architect`. Without a path, it selects the next meta as the scheduler does, change detection included.

## New `meta.json` fields

`_inputs` (what each phase last ran with, as hashes and start times) and `_emptyBrief` are engine-managed. Do not edit them; `PATCH /metas/:path` rejects them.

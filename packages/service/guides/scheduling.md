---
title: Scheduling
---

# Scheduling

## Weighted Staleness Formula

```
effectiveStaleness = actualStaleness × (normalizedDepth + 1) ^ (depthWeight × emphasis)
```

- **actualStaleness**: seconds since `_generatedAt` (capped at `MAX_STALENESS_SECONDS` = 31 536 000 seconds / 365 days if never synthesized or extremely stale). Bounding prevents `Infinity × depthFactor = Infinity` for all depths, which would make staleness-based prioritization meaningless.
- **normalizedDepth**: tree depth shifted so minimum = 0
- **depthWeight**: config exponent (default 0.5). Set to 0 for pure staleness ordering
- **emphasis**: per-meta `_emphasis` multiplier (default 1). Higher = updates more often

## Full Cycle per Tick

Each tick picks **one meta**, and the sequence runner runs every phase it owes back to back until it is fully fresh ([#257](https://github.com/karmaniverous/jeeves-meta/issues/257)): two phases when the architect does not run, three when it does. The phase-state machine stays: the sequence stops at the first failure, and a failed phase is retried on a later tick, alone. See [Orchestration](orchestration.md) for the runner.

### Priority Bands

Phases are prioritized by band:

1. **Critic** (band 1) — highest priority (finishing work)
2. **Builder** (band 2) — middle priority
3. **Architect** (band 3) — lowest priority (starting new work)

Within each band, candidates are ranked by weighted staleness, measured against one clock reading per scan, and a tie by meta path, so the order is the same on every call. A meta whose last run failed (it still has an `_error`) ranks after every meta that did not, whatever its band, so one failing meta cannot hold the scheduler. The meta with the highest-priority owed phase is selected per tick, and its sequence runs from that phase on.

### Scheduler Behavior

The built-in croner scheduler runs on the configured cron expression (default: hourly, `0 * * * *`; every 30 minutes before 0.21.0).

Each tick:

1. **Auto-seed** ([#231](https://github.com/karmaniverous/jeeves-meta/issues/231)) — if `autoSeed` rules are configured, walk for matching directories via the watcher and seed any that lack a `.meta/` directory. This runs on every tick, even while a sequence runs. One newly seeded meta is queued at once, and backoff resets to 1×; any others are picked by later ticks (a never-synthesized meta owes the architect)
2. **Skip while busy** — if a sequence is running or queued, the tick ends here, without advancing the backoff count. If a sequence was already running when the tick began, it arms one **catch-up tick**, which runs as that sequence ends, before the queue takes its next entry. A tick that skips only because of its own seed arms nothing, so a large seed does not drain back to back
3. **Backoff** — while backing off, the tick ends here (see [Adaptive Backoff](#adaptive-backoff))
4. Discover all metas via watcher `/walk` endpoint
5. **Tier 2 deep invalidation** (with I/O, `detectChanges`; skipped on a catch-up tick) — for fully fresh and rejected metas not in a running sequence (stalest first, up to `tier2ScanLimit`, default 50, stopping at the first that owes a phase), compare each meta's inputs with what its phases last ran with (`_inputs`): the structure hash, the effective steer (`_steer`, else `defaultSteer`) and the `_crossRefs` declaration invalidate the architect; an edit to one of the meta's own scope files since its builder last started or its architect last attempted (whichever is later), or a change in a child's or cross-ref's `_content`, invalidates the builder. A meta with no `_inputs` record is compared with a baseline instead (its own `_steer`, its current inputs and `_generatedAt`), so the upgrade itself invalidates nothing, except a meta whose child or cross-ref changed after the meta was last built, which rebuilds once. Each scanned meta's findings are written to `meta.json`: the invalidated phase state, any missing baseline, and a lifted rejection (any of these changes lifts one; an edit or a child or cross-ref change keeps its empty-brief count, a steer, structure or `_crossRefs` change resets it). A meta that shows no change has its `_generatedAt` bumped, so it is scanned again only after the others. If the pass fails, the tick selects from Tier 1 alone
6. **The owed-phase rule** (`resolvePhaseState`) — derive the phase state (reconstructing `_phaseState` for legacy metas), auto-retry failed phases (`failed` → `pending`) except a _rejected_ meta's architect (`_error.code` `EMPTY_BRIEF_REJECTED`: a rejected meta owes no phase), and apply **Tier 1** cheap invalidation (no I/O): a meta with no `_builder`, or one that holds only whitespace, owes the architect whatever its phase state (reason `firstRun`); a meta with persisted `_phaseState` whose phases are all `fresh` and whose `_synthesisCount >= architectEvery` owes the architect (reason `architectEvery`). This is computed, not persisted: the runner resolves the owed phase from `meta.json` by the same rule, so the phase the scheduler selected is the phase that runs
7. **Select** — pick the meta with the highest-priority owed phase (failed metas last, then critic > builder > architect, staleness then path tiebreak). A meta the previous tick picked but that owed nothing when it ran (a bug, logged at `warn`) is left out of this one tick
8. Enqueue the selected meta (if no candidates, increase backoff and return); the runner runs its full cycle
9. Check watcher uptime for restart detection → re-register virtual rules if needed

Step 6 is one rule (`resolvePhaseState`), which the runner and the `/queue` and `/status` routes also use. Ticks never overlap.

## Disabled Metas

Any meta with `_disabled: true` in its `meta.json` is excluded from automatic scheduling — the scheduler and the auto-select path of `POST /synthesize` both skip it. Manual triggers (`meta_trigger` with an explicit path or `POST /synthesize` with an explicit path) still run disabled metas on demand. Use `meta_update` (or `PATCH /metas/:path`) to toggle the flag.

## Adaptive Backoff

When no stale candidates are found:

- Backoff multiplier doubles (max 4×)
- Subsequent ticks are skipped based on `tickCount % backoffMultiplier`; a tick skipped because a sequence is running does not advance the count
- Backoff resets to 1× after **any successful phase execution** (not just full-cycle completion), and when auto-seed creates a meta

At the hourly default, a quiet instance checks for work at least every 4 hours.

## Queue Processing (Three-Layer Model)

The synthesis queue has three layers:

1. **Current** — the running sequence: its meta, its running phase, or between phases the phase owed next, and the running phase's start (path + phase + startedAt)
2. **Pending** — metas waiting to run, explicitly triggered (via HTTP/tools) or picked by a scheduler tick, processed in the order they were queued
3. **Automatic** — scheduler-computed candidates, listed on read; a tick queues one when nothing is running or pending

Key behaviors:

- Single-threaded: one sequence runs at a time, one phase at a time
- Pending entries are processed before automatic candidates
- Duplicate paths are rejected, including a path whose sequence is running (it answers `alreadyQueued`)
- `POST /queue/clear` removes every pending entry, whether triggered or scheduled; the running sequence goes on
- Errors are logged but don't block subsequent items
- A meta the scheduler picked that owes no phase when it runs is logged at `warn` (`Picked meta owes no phase; skipped next tick`) and left out of the next tick's selection. Selection and execution resolve the owed phase by the same rule, so this signals a bug. A manual trigger that owes nothing is logged at `info`

## Service Stats

`GET /status` reports `stats` for the running process: `totalSyntheses` counts completed cycles (a critic success, or a declined build), not executed phases; `lastCycleDurationMs` and `lastCycleAt` describe the last sequence that completed a cycle; `totalErrors` counts failed phases and `totalTokens` the tokens of every phase that succeeded and reported them. `serviceState` reads `synthesizing` for the whole of a sequence.

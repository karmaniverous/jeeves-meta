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

## Phase-Addressable Scheduling

The scheduler uses the phase-state machine to select **one phase per tick** across the entire corpus, instead of enqueuing full synthesis cycles.

### Priority Bands

Phases are prioritized by band:

1. **Critic** (band 1) — highest priority (finishing work)
2. **Builder** (band 2) — middle priority
3. **Architect** (band 3) — lowest priority (starting new work)

Within each band, candidates are ranked by weighted staleness, measured against one clock reading per scan, and a tie by meta path, so the order is the same on every call. A meta whose last run failed (it still has an `_error`) ranks after every meta that did not, whatever its band, so one failing meta cannot hold the scheduler. The single highest-priority owed phase is selected per tick.

### Scheduler Behavior

The built-in croner scheduler runs on the configured cron expression (default: hourly, `0 * * * *`; every 30 minutes before 0.21.0).

Each tick:

1. **Auto-seed** — if `autoSeed` rules are configured, walk for matching directories via the watcher and seed any that lack a `.meta/` directory
2. Discover all metas via watcher `/walk` endpoint
3. **Derive phase state** — reconstruct `_phaseState` for legacy metas without it
4. **Auto-retry** — promote `failed` → `pending` for all failed phases, except a _rejected_ meta's architect (`_error.code` `EMPTY_BRIEF_REJECTED`): a rejected meta owes no phase
5. **Tier 1 cheap invalidation** (no I/O) — a meta with no `_builder`, or one that holds only whitespace, owes the architect whatever its phase state (reason `firstRun`); a meta with persisted `_phaseState` whose phases are all `fresh` and whose `_synthesisCount >= architectEvery` owes the architect (reason `architectEvery`). This is computed, not persisted: when the queued meta runs, its owed phase is resolved from `meta.json` by the same rule, so the phase the scheduler selected is the phase that runs
6. **Select phase candidate** — pick the highest-priority owed phase (failed metas last, then critic > builder > architect, staleness then path tiebreak)
7. **Tier 2 deep invalidation** (with I/O, `detectChanges`) — for fully fresh and rejected metas (stalest first, up to `tier2ScanLimit`, default 50, stopping at the first that owes a phase), compare each meta's inputs with what its phases last ran with (`_inputs`): the structure hash, the effective steer (`_steer`, else `defaultSteer`) and the `_crossRefs` declaration invalidate the architect; an edit to one of the meta's own scope files since its builder last started or its architect last attempted (whichever is later), or a change in a child's or cross-ref's `_content`, invalidates the builder. A meta with no `_inputs` record is compared with a baseline instead (its own `_steer`, its current inputs and `_generatedAt`), so the upgrade itself invalidates nothing, except a meta whose child or cross-ref changed after the meta was last built, which rebuilds once. Each scanned meta's findings are written to `meta.json`: the invalidated phase state, any missing baseline, and a lifted rejection (any of these changes lifts one; an edit or a child or cross-ref change keeps its empty-brief count, a steer, structure or `_crossRefs` change resets it). A meta that shows no change has its `_generatedAt` bumped, so it is scanned again only after the others
8. Enqueue the selected phase (if no candidates, increase backoff and return)
9. Check watcher uptime for restart detection → re-register virtual rules if needed

Steps 3–5 are one rule (`resolvePhaseState`), which the queue processor and the `/queue` and `/status` routes also use.

## Disabled Metas

Any meta with `_disabled: true` in its `meta.json` is excluded from automatic scheduling — the scheduler and the auto-select path of `POST /synthesize` both skip it. Manual triggers (`meta_trigger` with an explicit path or `POST /synthesize` with an explicit path) still run disabled metas on demand. Use `meta_update` (or `PATCH /metas/:path`) to toggle the flag.

## Adaptive Backoff

When no stale candidates are found:

- Backoff multiplier doubles (max 4×)
- Subsequent ticks are skipped based on `tickCount % backoffMultiplier`
- Backoff resets to 1× after **any successful phase execution** (not just full-cycle completion)

## Queue Processing (Three-Layer Model)

The synthesis queue has three layers:

1. **Current** — the currently running phase (path + phase + startedAt)
2. **Overrides** — explicitly triggered entries (via HTTP/tools), processed with highest priority
3. **Automatic** — scheduler-computed candidates, processed after overrides

Key behaviors:

- Single-threaded: one phase runs at a time
- Override entries are processed before automatic candidates
- Duplicate paths in overrides are rejected
- `POST /queue/clear` removes only override entries
- Errors are logged but don't block subsequent items
- A queued meta that owes no phase when it runs is dropped with a `warn` log (`Queued meta owes no phase, dropped`). Selection and execution resolve the owed phase by the same rule, so this signals a bug
- Legacy `pending` and `state` fields remain for backward compatibility

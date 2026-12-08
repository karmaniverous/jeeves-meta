---
title: Concepts
---

# Concepts

## Meta Entities

A `.meta/` directory co-located with source content. Contains:

- `meta.json` — current synthesis state (content, prompts, tokens, errors)
- `archive/` — timestamped snapshots of previous syntheses
- `.lock` — transient lock file during active synthesis

## Ownership Tree

Meta entities form a hierarchy based on filesystem nesting. A `.meta/` directory **owns** its parent directory and all descendants, except subtrees that contain their own `.meta/`. Child meta syntheses are consumed as rollup inputs by parent metas.

## Synthesis Phases

A three-phase LLM pipeline managed by a per-meta phase-state machine:

1. **Architect** — analyzes scope structure, crafts a task brief (conditional: runs on structure change, steer change, or periodic refresh)
2. **Builder** — executes the brief, produces `_content` + structured fields; or, when the brief is unchanged since its last build, may decline (see below)
3. **Critic** — evaluates the synthesis, provides `_feedback` for the next cycle

## Builder Decline

When its inputs bring no significant change, the builder may decline to rewrite `_content` by answering `{ "_unchanged": true, "reason": "…" }`; an answer of exactly `ANNOUNCE_SKIP` is read as a decline with that reason. An answer that also holds a valid build anywhere is a build. A decline keeps `_content` and the builder's other fields, records the build in `_inputs.builder`, sets the builder and the critic `fresh`, bumps `_generatedAt` and increments `_synthesisCount`, and archives nothing. Since `_content` is unchanged, nothing that refers to the meta rebuilds, which is how a cross-ref cycle settles.

A decline is allowed only when `_content` exists and the brief is the one the last build ran with (its hash equals `_inputs.builder.brief`), so a new brief is always built at least once; a meta built before 0.21 cannot decline until its next build. The builder prompt offers the option exactly then, and not on the run after an invalid decline. A decline that is not allowed fails the builder with `INVALID_DECLINE`.

## Phase-State Machine (`_phaseState`)

Each meta tracks its three phases independently via `_phaseState: { architect, builder, critic }`. Each phase can be in one of five states: `fresh`, `stale`, `pending`, `running`, or `failed`.

The scheduler selects **one meta per tick** across the entire corpus, prioritizing by the band of the phase it owes (critic > builder > architect) and weighted staleness within each band, and the sequence runner runs every phase that meta owes back to back, a full cycle ([#257](https://github.com/karmaniverous/jeeves-meta/issues/257)). A sequence stops at its first failure. This enables:

- **Surgical retries** — only the failed phase reruns; upstream/downstream untouched
- **Auto-retry** — failed phases are promoted `failed` → `pending` on later ticks
- **Full-cycle completion** — archive snapshot + `_synthesisCount` increment only when all three phases are `fresh`; a declined build counts the cycle but takes no snapshot
- **Backward compatibility** — `derivePhaseState()` reconstructs the state from legacy fields on first load

## Cross-Meta References (`_crossRefs`)

A meta can declare explicit relationships to other metas via the `_crossRefs` property — an array of owner paths. Referenced metas' `_content` is included as context for the architect and builder steps (not the critic), enabling organizational views that aggregate across source domains without requiring data co-location.

Cross-refs form a heterarchical mesh orthogonal to the ownership tree. Cycles are permitted (A refs B, B refs A — each reads the other's last-synthesized content). No transitive closure: if A needs C's content, declare the ref explicitly.

When a referenced meta's `_content` changes, the referencing meta's builder is invalidated the next time change detection scans it (#171), and the builder's context marks that cross-ref as changed since the last build. Each meta still synthesizes on its own schedule, one meta per tick, so a cycle of references rebuilds in turn rather than all at once.

## Staleness

A meta is stale when one of its own scope files was modified after its builder last started or its architect last attempted, whichever is later (see [Change-Detection Records](#change-detection-records-_inputs)). The scheduler uses a weighted formula incorporating tree depth and per-meta emphasis to prioritize which meta to synthesize next.

Set `_disabled: true` on a meta to exclude it from automatic staleness scheduling. Disabled metas are never selected by the scheduler or by the auto-select path of `POST /synthesize`, but manual triggers (`meta_trigger` with an explicit path, or `POST /synthesize` with an explicit path) still run them.

## Change-Detection Records (`_inputs`)

Each phase records what it ran with, as hashes, in the engine-managed `_inputs` property. Change detection (the scheduler's Tier 2 pass) compares a meta's current inputs with these records:

- `_inputs.architect` — written at every architect attempt, success or failure: the effective steer (the meta's own `_steer`, else the service's `defaultSteer`), the `_crossRefs` declaration, `attemptedAt`, and the `_content` of each child and cross-ref it saw. A change to the steer or the declaration re-runs the architect.
- `_inputs.builder` — written at every build: `startedAt`, the brief, and the `_content` of each child and cross-ref it saw. A change to a child's or cross-ref's `_content`, or an edit to one of the meta's own files after `startedAt`, re-runs the builder.

A child's or cross-ref's `_content` counts, not its bookkeeping: writes to a child's `meta.json` that leave `_content` unchanged change nothing, so an edit propagates upward one level per rebuild. A missing or deleted child or cross-ref counts as empty, so adding or removing one is a change. Both times are taken before the scope walk, so an edit made while a phase runs is caught by the next scan.

A meta built before 0.21 has no records. The first time change detection reaches it, it is compared with a baseline instead: its own `_steer`, its current inputs, and its `_generatedAt` as both times. A child or cross-ref that changed after the meta was last built counts as changed, so the meta rebuilds once. A meta never built gets no baseline: its first build treats every child, cross-ref and file as new.

## Progressive Synthesis (`_state`)

The builder can populate an opaque `_state` field in `meta.json` to carry forward intermediate progress across cycles. On timeout (`SpawnTimeoutError`), the service attempts to salvage any advanced `_state` from partial output — preserving progress even when the full synthesis fails.

## Token Tracking

Each meta records token usage from LLM subprocess calls:

- `_architectTokens` (integer) — token count from last architect subprocess call
- `_builderTokens` (integer) — token count from last builder subprocess call
- `_criticTokens` (integer) — token count from last critic subprocess call
- `_architectTokensAvg` (number) — exponential moving average of architect token usage (decay 0.3)
- `_builderTokensAvg` (number) — exponential moving average of builder token usage (decay 0.3)
- `_criticTokensAvg` (number) — exponential moving average of critic token usage (decay 0.3)

Both are written after each successful phase whose session reported a token count, a declined build included ([#172](https://github.com/karmaniverous/jeeves-meta/issues/172)). A failed phase, or one whose session reported no count (as a session that yielded may not), leaves both unchanged. `/preview`'s cost estimate prefers the averages when present.

## Ancestor Builder Hash (`_ancestorBuilderHash`)

SHA-256 hash of the parent meta's `_builder` text at the time of last synthesis. Observability only — no invalidation cascade is triggered by changes.

## Lock Staging

Synthesis results are staged in a `.lock` file before being committed to `meta.json`. If the process crashes between staging and commit, `meta.json` is untouched — "never write worse."

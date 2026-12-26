---
title: Orchestration
---

# Orchestration

The sequence runner, `runSequence()`, takes one queued meta and runs **every phase it owes, back to back**, until it is fully fresh ([#257](https://github.com/karmaniverous/jeeves-meta/issues/257)). The scheduler decides when, and which meta; manual triggers enter the same runner. A sequence runs two phases when the architect does not run (builder, critic) and three when it does.

1. **Checks**, in this order: the meta still exists (else `info`); it is not already in a sequence (else `info`); a manual trigger on a meta rejected for empty briefs lifts the rejection with a fresh count; a scheduled pick of a `_disabled` meta stops (manual triggers run it); a meta whose scope is empty (no files, children or cross-refs) is settled, every phase `fresh` and `_content` kept; an active `.lock` another process wrote ends the sequence at `info`, while one the service itself holds for a change-detection write is waited for, up to 10 seconds, and ends the sequence at `info` if still held then (the lift and the settle write only under the lock, so they end or wait the same way, and each phase reads `meta.json` again once it holds the lock); a meta that owes nothing is logged, at `warn` and skipped on the next tick for a scheduled pick, at `info` for a manual one
2. **Hold** — the meta is held in the service's sequence guard for the whole sequence, so `POST /synthesize` answers `alreadyQueued` for it and change detection skips it
3. **Resolve** — the owed-phase rule (`resolvePhaseState`) names the phase the meta owes
4. **Execute** — run that phase (`runArchitect`, `runBuilder` or `runCritic`) under its staging `.lock`
5. **Persist** — lock-staged write of updated `_phaseState`, the phase output, and the phase's `_inputs` record (every spawned architect attempt and every build; see [Concepts](concepts.md#change-detection-records)), merged onto `meta.json` as read at write time
6. **Repeat** — re-read `meta.json` and the live config, and resolve again. The sequence stops when the meta owes nothing more, a phase fails, the builder declines, or a scheduled meta was set `_disabled` meanwhile. Each phase runs at most once per sequence, so a re-invalidation (for example `architectEvery` reached by this cycle) waits for a later tick
7. **Complete the cycle** — a critic success that leaves every phase `fresh`, or a declined build, increments `_synthesisCount`; a critic success also archives a snapshot and prunes the archive
8. **Baselines** — any change-detection baseline the meta lacked when the sequence started, computed from the meta as read then, is written last, unless a phase wrote that record itself

A failed phase leaves later phases unchanged; it is retried on a later tick. A restart mid-sequence does not resume it: each finished phase is saved, and the priority bands pick the half-finished meta first.

### Abort and Shutdown

`POST /synthesize/abort` sets the running sequence's abort flag and aborts the executor. Each sequence starts with a fresh flag; the runner checks it before each phase, and the executor observes it during the spawn. A phase that is running when the abort lands is recorded `failed` with `_error.code` `ABORT` (an architect attempt also records its `_inputs.architect`); an abort between phases stops the sequence and marks nothing failed. The runner is the only writer of phase results: the abort route writes nothing and leaves the `.lock` to the runner. `queue.current` stays set for the whole sequence: its `phase` is the running phase, or between phases the phase owed next, which is what the abort answers with.

On SIGTERM or SIGINT the service stops the scheduler, drops queued entries, aborts the running sequence as an operator abort does, waits up to 10 seconds for the runner to record the aborted phase, closes the server and exits. The aborted phase is retried after restart.

### Phase-State Machine

Each meta carries `_phaseState: { architect, builder, critic }` where each value is one of: `fresh`, `stale`, `pending`, `running`, `failed`.

**Invariant:** At most one phase is `pending` or `running`, and it is the first non-fresh phase in pipeline order. When `enforceInvariant()` runs after every transition, stale phases that become the first non-fresh phase are promoted to `pending`; non-first `pending` phases are demoted to `stale`.

**Key transitions:**

- Architect invalidated → `architect: pending` (downstream `fresh` phases become `stale`; already non-fresh phases keep their state). Triggers: structure hash change, a change to the effective steer (`_steer`, else `defaultSteer`), cross-refs declaration change, `_synthesisCount` ≥ `architectEvery`, or no brief (no `_builder`, or one that is only whitespace).
- **Progressive metas** (`_state` present): structure changes invalidate builder instead of architect, since the cursor handles incremental processing.
- Builder invalidated (an edit to one of the meta's own files, or a child's or cross-ref's `_content` change, when architect is fresh) → `builder: pending`; `critic` → `stale` if was `fresh`. When architect is not fresh, builder stays `stale` (not promoted to `pending`).
- Architect success → `architect: fresh`, `builder: pending` (or stays `failed`), `critic` → `stale` if was `fresh`. Also resets `_synthesisCount` to 0.
- Builder success → `builder: fresh`, `critic: pending` (or stays `failed`). Architect state preserved.
- Critic success → `critic: fresh`; if all three fresh → full-cycle complete: the runner increments `_synthesisCount`, then archives via `createSnapshot()` and `pruneArchive()`
- Any phase failure → that phase: `failed`; other phases untouched (surgical retry)
- Phase selected for execution → transitions to `running` before executor spawns
- Next tick → `failed` phases promoted to `pending` for auto-retry

### Module Structure

| Module | Responsibility |
| --- | --- |
| `runSequence.ts` | The sequence runner: the checks, then the phase loop (`runPhases.ts`), cycle completion and missing baselines |
| `runPhase.ts` | Per-phase executors: `runArchitect`, `runBuilder`, `runCritic`; lock-staged persistence via `persistPhaseState()`, which merges each result onto `meta.json` as read at write time, so a `PATCH` made mid-phase survives, and logs the [#212](https://github.com/karmaniverous/jeeves-meta/issues/212) diagnostics |

### Error Handling

- **Phase failure**: the phase transitions to `failed`; other phases are untouched
- **Auto-retry**: failed phases are promoted to `pending` on the next scheduler tick
- **Architect failure**: the architect is retried before the builder, so a builder never runs on a brief the architect failed to replace
- **Empty brief** (`EMPTY_BRIEF`): an empty or whitespace architect output is never stored as `_builder`. The architect fails, and `_emptyBrief` counts consecutive empty briefs with the last output's length and tokens. When the count reaches `emptyBriefRetries` the meta is rejected (`EMPTY_BRIEF_REJECTED`): it owes nothing until change detection sees an own-file edit, an architect input change or a child or cross-ref `_content` change, or until a manual trigger. A non-empty brief removes `_emptyBrief`
- **Invalid decline** (`INVALID_DECLINE`): the builder declined when a decline was not allowed (a changed brief, or no `_content`; see [Builder Decline](./concepts.md#builder-decline)); `_content` is untouched and the next run's prompt does not offer the decline
- **Builder output that does not parse**: the builder fails as before, and the service logs at `warn` the first 500 characters of the raw output and whether the session's history calls `sessions_spawn` or `sessions_yield` (`null` when the history could not be read), so a lost-output case ([#213](https://github.com/karmaniverous/jeeves-meta/issues/213)) can be told from a malformed answer
- **No output** (`NO_OUTPUT`): a session that ends with no output file and no assistant text fails its phase; it is retried normally and does not count as an empty brief
- **Builder timeout (`SpawnTimeoutError`)**: attempts to salvage advanced `_state` from partial output; if `_state` progressed, it is persisted alongside the `failed` phase state
- **Errors never block the queue**: logged, reported, queue advances

### The Executor

`GatewayExecutor` spawns each phase's session through the gateway with `expectsCompletionMessage: false`, so a finished phase does not wake the main session. It polls `sessions_list`, reads the session's `sessions_history` on each poll once the list reports the session complete, and collects the output file the session writes. A session is complete when `sessions_list` reports it `done`, `completed`, `timeout` or `killed`, or no longer lists it; a listed session with no `status` is still running (a yielded session reads that way).

- **Output file present**: collected, with the session's `totalTokens` read at that moment. A session that reports no `totalTokens` records no token count: the phase's `_<phase>Tokens` keeps its last value.
- **No file, last assistant message a `sessions_yield` call** (called directly or through the deferred-tool wrapper): the session is waiting for a sub-agent and writes its file after it resumes, so the executor keeps polling for the file until the safety valve (the gateway's run timeout plus 60 s, else 1 hour) ([#213](https://github.com/karmaniverous/jeeves-meta/issues/213)). This applies to a session that reads `done` or `completed`, or that has left the list; a `killed` session never resumes, so it is not waited for and is handled as in the next bullet.
- **No file, no yield**: a short grace for the file (`stagingRetries` × `stagingRetryDelayMs`), then the last assistant text, else `NO_OUTPUT`.

### Lock Staging ("Never Write Worse")

Results are staged in `.lock` before being committed to `meta.json`. If the process crashes:

- Before staging: `meta.json` is untouched
- After staging, before commit: `meta.json` is untouched; stale `.lock` cleaned at next startup
- After commit: synthesis is preserved

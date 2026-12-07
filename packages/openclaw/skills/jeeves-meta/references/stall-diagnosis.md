# Diagnosing a stalled jeeves-meta

Use when `meta_status` reports `healthy`/`idle` but `stats.lastCycleAt` stops advancing, or metas go stale although the service is up.

This is **diagnose-only**. Change nothing on the live service (no `meta_update`, `meta_unlock`, `meta_config_apply`, file edits) until the owner picks an option from step 9.

Bundled scripts (paths relative to this skill's directory; both read only, neither spawns processes):

- `scripts/enqueue-runs.cjs`: groups the service log into runs of repeated enqueues.
- `scripts/trap-scan.cjs`: **temporary.** It checks only for the state behind [jeeves-meta#253](https://github.com/karmaniverous/jeeves-meta/issues/253) and is to be removed when #253 is fixed. As of this skill's authoring #253 is open. Check `gh issue view 253 --repo karmaniverous/jeeves-meta`; if it is closed and released on the running service, skip step 5 and delete the script.

## Steps

1. **Live state.** Call `meta_status` and `meta_config`. Record `lastCycleAt`, `totalSyntheses` (it counts phases, not cycles), `nextPhase`, `metaCounts` and `logging.file` (`<log path>`). Done when you know the log path and the time of the last completed phase.

2. **Group the log by enqueue runs.** Create a scratch directory for output if you want to keep it, then run `node scripts/enqueue-runs.cjs <log path> <fromISO> [toISO]`. Ignore the log file's modification time: it can look stale while the service is writing. Done when you have a list of `start..end xN path phase` runs interleaved with `auto-seeded meta` lines, restarts and warnings.

3. **Read the runs.** A healthy scheduler shows each meta for 3 consecutive ticks (architect, builder, critic). The _same path and phase_ repeated for many ticks is a silent no-op: at `info` level the only line is `Enqueued phase candidate`, and the drop is logged at `debug`. If apparent recoveries line up with `auto-seeded meta` lines, the scheduler is not recovering: it only runs new seeds, and the trapped meta wins every other tick. Also count enqueues of metas that were _not_ seeded during the log window: near zero means Tier 2 is starved. Done when you have named the trapped path, when the run started, and whether the stall is continuous.

4. **Inspect the trapped meta.** Read its `.meta/meta.json` keys, list its directory, and call `meta_preview` with its path. Compare the preview's `owedPhase` with what the runner did. If preview says `architect` (`firstRun`) while the runner no-ops, the picker and runner disagree. Done when the disagreement is confirmed or ruled out.

5. **Scan for every meta in the trap state** (temporary, #253 only). Run `node scripts/trap-scan.cjs [serviceUrl]`; over about 1,900 metas it takes roughly a minute, so allow for that when running it (a long exec timeout, or poll). Then call `meta_preview` for each hit and record `scope.ownedFiles`. Done when each trapped meta is classed as _empty_ (0 files, no children, no `_crossRefs`) or _has content, never synthesized_.

6. **Read the scheduler source on `origin/main`.** In `<dev repo>` run `git fetch`; the local checkout may be on a feature branch, so read with `git show origin/main:<path>`. Compare, and cite line numbers:
   - the picker: `packages/service/src/phaseState/phaseScheduler.ts`, `buildPhaseCandidates` (Tier 1)
   - the runner: `orchestrator/orchestratePhase.ts` (`orchestrateTargeted`, the owed-phase early return before `isEmptyScope`)
   - `scheduler/index.ts` (`tick`; Tier 2 is reached only when Tier 1 has no winner)
   - `bootstrap.ts` (the "Phase skipped" debug log)

   Done when the mechanism is stated with file:line evidence. Paths may move between releases: locate them with `git grep` if they differ.

7. **Cross-reference open issues and PRs.** Run `gh issue list -R karmaniverous/jeeves-meta --state open --limit 100 --json number,title` and print one line per issue (in PowerShell use `ForEach-Object`: joining fields with `-join` scrambles them). Also run `gh pr list --state all --limit 8` and search closed issues for `scheduler OR stall OR empty scope OR Tier`. For each candidate fix PR, `git fetch origin <headRef>` and read the changed functions at `FETCH_HEAD`. Simulate a trapped meta of each class (empty / has content) through the patched picker, then runner, then empty-scope handling, and decide whether the next tick can reach Tier 2. Done when each related issue or PR is labelled _this bug / same root cause / same family / unrelated_, and any fix PR is marked _sufficient_ or _gap: <what>_.

8. **Check your own notes for prior actions.** Search your memory or notes for issues already filed and workarounds already applied (for example a disabled meta). A workaround that disables one trapped meta hands the trap to the next one. Done when your report reflects them and corrects any earlier "cause unknown" claim.

9. **Report.** Write the diagnosis to `<report path>` with sections Summary, Evidence, Mechanism, trapped-meta table, Cross-reference table, Fix gap and Stop-gap options. Give the owner a link to it. Offer the options below without applying them, record a line in the day's notes, and wait.

## Stop-gap options to offer (apply only on approval)

- **Empty metas:** `meta_update { _disabled: true }`.
- **Metas with content in the trap:** after a backup, hand-remove `_phaseState` from `meta.json` so the runner derives `architect: pending`. `meta_update` cannot remove it.
- Disabling only the empty ones does not help while the bug is unfixed: the next trapped meta takes over.
- After unblocking, the backlog drains at one phase per tick (three per meta). Offer a shorter `schedule` while it catches up.

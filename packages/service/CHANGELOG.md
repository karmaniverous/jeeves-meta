# Changelog

All notable changes to this project will be documented in this file.

## [0.24.2] - 2026-12-26

### 🐛 Bug Fixes

- *(service)* Spawn phase sessions without waking the main session

### 📚 Documentation

- *(service)* Say that only a builder's sentinel is a decline

### 🧪 Testing

- *(service)* Move the quiet spawn test to a small file, and reword the sentinel's comment

## [0.24.1] - 2026-12-25

### 🐛 Bug Fixes

- Record the wire baseline from source, and give a meta with a null _id a new one
- Refuse a release of a package that doesn't list the siblings it needs
- *(service)* Match pathPrefix from the start of the path
- *(service)* [**breaking**] Document that pathPrefix takes a full, case-sensitive path

GET /metas?pathPrefix= matches a directory's full path,
not text anywhere in a path. See packages/service/guides/migrating-to-0.24.md.


- *(service)* Redact secrets in the log and in config replies with redactConfig
- *(service)* Leave the config file's text out of the apply route's log

### 🔨 Refactoring

- *(service)* Use isUnderPath to skip nested child metas

### 📚 Documentation

- *(service)* Correct two comments on staleness and tokens
- Correct the property comments that didn't match the code
- Say the same about _generatedAt and start-up everywhere
- Describe the queue's waiting layer as it works

### 🧪 Testing

- *(service)* Give waits on a condition 30 seconds
- *(service)* Check lock waits without timing them
- *(service)* Wait with expect.poll, which takes the shared limit
- Remove tests that repeat a declaration or another test
- *(service)* Check the restart warning for every field that needs one
- *(service)* Name every reply that carries Retry-After
- *(service)* Check that a new schedule gives no restart warning

### ⚙️ Chores

- Take the tooling and CI from repo-tools and karmaniverous/ci

### 📦 Dependencies

- *(deps)* Depend on @karmaniverous/jeeves ^0.18.0
- *(deps)* Take repo-tools 0.4.2
- *(deps)* Take jeeves-watcher-sdk 0.7.0
- *(deps)* Take jeeves-meta-core 0.8.0 and jeeves-meta-sdk 0.5.0

## [0.23.0] - 2026-12-21

### 📦 Dependencies

- *(deps)* Update dependencies within peer constraints; jeeves 0.17.2, watcher-sdk 0.6.0, rollup 5

### 💼 Other

- Updated core
- Updated sdk

## [0.22.0] - 2026-12-14

### 📦 Dependencies

- *(deps)* Update dependencies within peer ranges
- *(deps)* Depend on @karmaniverous/jeeves ^0.17.0 and jeeves-watcher-sdk ^0.5.0

### 💼 Other

- Sorted package.json
- Updated core
- Updated sdk

## [0.21.0] - 2026-12-08

### 🚀 Features

- *(service)* [**breaking**] ResolvePhaseState(meta, config) returns the owed phase and its reasons

a meta whose _builder is missing or whitespace-only now
owes the architect even when another phase is pending or failed, so
GET /status nextPhase and GET /queue owedPhase can differ from 0.20. See
packages/service/guides/migrating-to-0.21.md.


- *(service)* _inputs and _emptyBrief in the meta schema, with hashes and baselines
- *(service)* DefaultSteer in service config, with the effective steer helper (#214)
- *(service)* [**breaking**] DetectChanges compares a meta's inputs with what its phases ran with (#171, #258, #259)

Tier 2 now invalidates a meta's builder when one of its
own scope files is edited, or a child's or cross-ref's _content changes,
and skipUnchanged: false rebuilds a meta on every Tier 2 turn. Steer and
_crossRefs changes are compared with what the architect last ran with,
not the latest archive. See packages/service/guides/migrating-to-0.21.md.


- *(service)* Phases record what they ran with; the builder's context compares hashes
- *(service)* Tier 2 runs detectChanges and persists what it finds (#171, #258, #259)
- *(service)* The architect and critic prompts take the effective steer (#214)
- *(core)* ListMetas errorCode and preview inputStatus edit fields
- *(service)* [**breaking**] Status surfaces take owedPhase from the rule; errorCode

`GET /metas` items carry `errorCode`, and their
`owedPhase` follows the owed-phase rule; see
packages/service/guides/migrating-to-0.21.md.


- *(service)* Extract the selection function
- *(service)* /preview is a forecast
- *(service)* Queue entries carry their origin
- *(service)* [**breaking**] POST /synthesize answers 404, persists detection, lifts rejection

`POST /synthesize` with a path that has no meta.json
answers 404 META_NOT_FOUND instead of 202; see
packages/service/guides/migrating-to-0.21.md.


- *(service)* [**breaking**] Drop the meta-archive rule; deprecate metaArchiveProperty

archive snapshots are no longer tagged by a meta-archive
watcher rule, and metaArchiveProperty is ignored. See
packages/service/guides/migrating-to-0.21.md.


- *(service)* [**breaking**] Archives from disk; hide the bookkeeping fields

archive entries are the snapshots themselves (_id,
_archivedAt, ...), no longer the meta-archive rule's watcher payloads
(meta_id, archived, archived_at). See
packages/service/guides/migrating-to-0.21.md.


- *(service)* [**breaking**] EmptyBriefRetries, hourly schedule and the new phaseEnd default

an instance without a configured schedule now runs hourly
instead of every 30 minutes. See packages/service/guides/migrating-to-0.21.md.


- *(service)* An empty architect brief fails, counts, and rejects at the limit
- *(service)* Yield-aware executor, NO_OUTPUT, and tokens at collection
- *(service)* The builder may decline an unchanged brief
- *(service)* Log a builder parse failure with the session's spawn and yield calls
- *(service)* Declined builds in phaseEnd, token averages, and D's migration items
- *(service)* A sequence guard holds the metas a sequence runs on
- *(service)* [**breaking**] The sequence runner runs a meta's owed phases back to back

a scheduled tick or a manual trigger now runs every
phase the meta owes, back to back, instead of one phase. See
packages/service/guides/migrating-to-0.21.md.


- *(service)* Abort and shutdown stop the whole sequence
- *(service)* [**breaking**] The tick auto-seeds first, skips during a sequence and catches up

a tick no longer waits for an idle queue before
auto-seeding, queues a seeded meta at once, and may run one catch-up
tick after a long sequence. See packages/service/guides/migrating-to-0.21.md.


- *(service)* [**breaking**] Stats count completed cycles; /status is synthesizing for a whole sequence

/status stats.totalSyntheses now counts completed
cycles, not phases. See packages/service/guides/migrating-to-0.21.md.



### 🐛 Bug Fixes

- *(changelog)* Give dependency-only releases a section (#252)
- *(changelog)* Stop listing release-it's release commits (#252)
- *(changelog)* Hide only release-it's release commits; say when a release changed nothing (review)
- *(service)* Run the phase Tier 1 selected for a queued meta; one rule for /queue (#249)
- *(service)* ComputeInvalidation returns the state an actor saves, not the retried one (review)
- *(service)* A child not yet synthesized is listed as such, not as unchanged (review)
- *(service)* A progressive meta's structure change resets a lifted rejection's count (review)
- *(service)* ANNOUNCE_SKIP records its inputs but keeps the last build's brief hash (review)
- *(service)* The builder's context carries the effective steer too (review)
- *(service)* Staleness ties rank in the same order every call
- *(service)* Every phase write refreshes the meta list; C1 docs
- *(service)* A manual trigger resets the empty-brief count (review)
- *(service)* The selection time bound counts from the request start (review)
- *(service)* /preview names a lifted rejection (review)
- *(service)* A failed Tier 2 pass falls back to the Tier 1 answer (review)
- *(service)* /preview names every owed architect's reason (review)
- *(service)* /preview names an architect left pending, not a retry (review)
- *(service)* The hot-reload runtime warns about metaArchiveProperty (review)
- *(service)* Archive snapshots leave out _inputs (review)
- *(service)* No yield wait for a killed session (review)
- *(service)* A valid build wins over a decline in the same output (review)
- *(service)* The default phaseEnd omits empty parentheses for a reasonless decline (review)
- *(service)* Phase writes merge onto a fresh read of meta.json
- *(service)* The runner writes only under its lock; baselines from sequence start; current from the start (review)
- *(service)* The runner waits for an in-process lock holder (Q74)
- *(service)* Each phase reads meta.json under the lock; the lock wait observes abort and staging (review)
- *(service)* Wait on in-process lock holders by registry, not file state (review)
- *(service)* AcquireLock honours the in-process registry; a same-pid leftover is another process's (review)
- *(service)* Distinct abort logs; start-up cleanup spares in-process holders (review)
- *(service)* The sequence guard compares paths with forward slashes

### 🔨 Refactoring

- *(service)* Drop two dead branches; bring the docs in step
- *(service)* Review nits: dead staleness helper, logged failures, derived type, docs
- Review nits on the watcher client, meta_list and tests (review)
- *(service)* Read session history only once a session can be collected (review)

### ⚡ Performance

- *(service)* Read related metas' archives only for a pre-0.21 builder baseline (review)

### 📚 Documentation

- Migrating-to-0.21.md with PR B's items; scheduling and config docs follow
- Invalidation triggers, delta files and cross-ref freshness follow 0.21's change detection
- *(service)* Restore the scheduling guide's tick steps 6-9 (review)
- *(service)* Steer, architect-record and _inputs comments say what the code does (review)
- *(service)* An aborted architect attempt gets no record until task 40 (review)
- *(service)* The pending reason covers a manual trigger's lift (review)
- Archives without the meta-archive rule
- *(service)* Migration guide gains the C1 and C2 items
- *(service)* The executor guides follow the killed and history-order fixes (review)
- *(service)* History is read on each poll after completion; a killed yield falls back (review)
- A full cycle per tick and per trigger, the catch-up tick and stats
- *(service)* [**breaking**] Complete the 0.21 migration guide

full-cycle triggers and the stats meaning are described
in packages/service/guides/migrating-to-0.21.md.



### 🧪 Testing

- *(service)* Cover the Tier 2 call site, empty-scope settling, an unreadable archive and a lifted built meta
- *(service)* The orchestrator passes the previous build time to a pre-0.21 builder (review)
- *(service)* Only the cross-refs new to a build are marked (review)
- *(service)* Pin /preview's phaseState for a failed builder (review)
- *(service)* Pin C1's replay departures
- *(service)* List the ranking change in the replay departures (review)
- *(service)* Pin the meta-list refresh after every orchestration (review)
- *(service)* The queue departures state 0.19.0's order (review)
- *(service)* Replay archive and bookkeeping departures from 0.19.0
- *(service)* ReadArchiveFromDisk's limit and missing archive
- *(service)* Config apply reaches the deprecation check (review)
- *(service)* The gateway client's error and status paths
- *(service)* Pin the sessions_history arguments (review)
- *(service)* Cover the finishing-pass gaps; one finalize base in the runner
- *(service)* Pin the start baselines' child times and the lift's lock release (review)
- *(service)* Cleanup spares only the registered lock; its TSDoc says so (review)
- *(service)* The cleanup test's leftover is an own-pid active lock (review)
- *(service)* Windows-safe paths and a deterministic lock-wait abort

### ⚙️ Chores

- *(release)* Guard sibling ranges before each release (#230)
- *(service)* Comment wording and unused scan stubs (review)
- Updated core
- Updated sdk

### 📦 Dependencies

- *(deps)* Jeeves ^0.13.0 and jeeves-watcher-sdk ^0.4.3 (#256)

### 💼 Other

- Removed cross-env

## [0.20.1] - 2026-11-23

### 📦 Dependencies

- *(deps)* Jeeves 0.11.1 with jeeves-watcher-sdk 0.4.2, patch/minor updates

### 💼 Other

- Updated core
- Updated sdk

## [0.20.0] - 2026-11-14

### 🚀 Features

- *(service)* Watcher SDK replaces HttpWatcherClient (T3)
- *(core)* META_CATALOG, metaHealthSchema and META_ERROR_CODES (T4)
- *(service)* [**breaking**] Routes on META_CATALOG with standard errors (T6)

error replies use Fastify's standard body { statusCode, code, error, message } with META_* codes, and malformed requests answer 400 FST_ERR_VALIDATION instead of 500. See packages/service/guides/migrating-to-0.20.md.


- *(sdk)* @karmaniverous/jeeves-meta-sdk (T8)
- *(service)* CLI commands on the SDK (T9)
- *(service)* GET /status answers 200 'starting' during start-up

### 🐛 Bug Fixes

- *(service)* CLI commands initialise jeeves before resolving the service URL
- *(service)* GET /status answers from the cached meta list

### 🔨 Refactoring

- *(service)* Use jeeves computeInsiderKey (T2)

### 📚 Documentation

- [**breaking**] Catalog, SDK, error codes and migration guide (T11)

error responses use Fastify's standard body with META_* codes, malformed requests answer 400 FST_ERR_VALIDATION, and Node >=24.22.2 is required. See packages/service/guides/migrating-to-0.20.md.



### 🧪 Testing

- *(service)* Record the 0.19.0 wire baseline (T1)
- *(service)* Split the wire fixture corpus out of wireApp (300-line limit)
- *(service)* Error contract tests (T7)
- T12 review fixes

### ⚙️ Chores

- Adopt @karmaniverous/jeeves 0.8.0
- [**breaking**] Jeeves 0.11.0 and Node >=24.22.2 (T2)

Node >=24.22.2 is required, and the two config error bodies above changed shape. See packages/service/guides/migrating-to-0.20.md.



### 💼 Other

- Updated dependencies
- Updated core
- Updated sdk dependency
- Updated core
- Updated core
- Updated sdk

## [0.19.0] - 2026-10-14

### 🚀 Features

- *(service)* Send a jeeves-server machine key to resolve-path (#226)

### 🐛 Bug Fixes

- *(release)* GitHub release notes and changelog use the new version tag
- *(service)* Address Copilot review on #228

### 🧪 Testing

- *(service)* Config/apply missing-file test supplies the required fields

### 🔧 Build & CI

- Tag-aware changelog and release notes, <package>@<version> release names (#224, #225)

### ⚙️ Chores

- Update @karmaniverous/jeeves to 0.7.0 and dependencies

### 💼 Other

- Updated core

## [0.18.0] - 2026-09-29

### 🚀 Features

- *(service)* [**breaking**] Remove unused public library API

the @karmaniverous/jeeves-meta package no longer exports a
public library API. It was unused: no ecosystem consumer imports it (shared
schemas/types/constants come from @karmaniverous/jeeves-meta-core). The
package ships only the jeeves-meta service and CLI.


- [**breaking**] Move service to @karmaniverous/jeeves 0.6.0-4; approve lefthook scripts

META_COMPONENT in @karmaniverous/jeeves-meta-core no longer
has sectionId or dependencies.



### 🐛 Bug Fixes

- *(release)* Use --github.preRelease for release-it 21
- *(service)* Tests read prompts and core from source, not dist
- *(service)* Route config apply through core handler

### 🔨 Refactoring

- *(service)* [**breaking**] Drop library entry; package is CLI/service only

@karmaniverous/jeeves-meta no longer has a package entry
point; importing or require.resolve-ing the package by name fails. Use the
jeeves-meta bin (the core service manager and npx already do); shared
types and schemas live in @karmaniverous/jeeves-meta-core.



### 🔧 Build & CI

- Update root package-lock in release-it after:bump hook

### ⚙️ Chores

- *(knip)* Remove dead barrel/convenience re-exports; treat service entry as public API
- Apply prettier; ignore generated/templated files

### 📦 Dependencies

- *(deps)* Ncu --peer (keep @karmaniverous/jeeves pinned)
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-6
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-7
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-8
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-9

### 💼 Other

- Updated jeeves

## [0.17.0] - 2026-06-27

### 🚀 Features

- Templated progress reporting + status meta counts

### 🐛 Bug Fixes

- Use server resolve-path API for progress links
- Address copilot review comments (#211)

### 🔨 Refactoring

- Use core fetchWithTimeout in HttpWatcherClient
- SOLID/DRY pass — single-source template defaults, hot-reload fix, consistent fetchWithTimeout

### 📚 Documentation

- Sync guides, SKILL.md, and migration instructions with #210 and PR #248 changes

### 🧪 Testing

- Fill coverage gaps — hot-reload detection, config defaults, metaCounts, missing phase

## [0.16.3] - 2026-06-25

### 🐛 Bug Fixes

- Batch resolve #204, #206, #207, #208

### 💼 Other

- Updated core

## [0.16.2] - 2026-06-24

### 🚀 Features

- Release 0.17.0 batch (#178, #185, #187, #188, #190, #191, #192, #193, #202, #203)

### 🐛 Bug Fixes

- Abort check in staging retry loop, accurate updateMeta description (copilot review)

### 🔨 Refactoring

- SOLID/DRY pass — extract formatAge, fix staging retry semantics, hoist nonFreshStatuses

### 🧪 Testing

- Validate coverage and documentation sync

### 💼 Other

- Updated core

## [0.16.1] - 2026-06-23

### 🐛 Bug Fixes

- Batch fixes #179, #184, #194, #199, #200
- Normalize .meta suffix in queue path comparisons

## [0.16.0] - 2026-06-17

### 🚀 Features

- Delegate subagent timeout to gateway lifecycle (#197)

### 💼 Other

- Updated core

## [0.15.12] - 2026-06-13

### 🚀 Features

- V0.16.0 bug fixes and enhancements (#174, #175, #176, #177, #181, #182, #183, #186, #189)

### 🐛 Bug Fixes

- Address copilot review comments

### 🔨 Refactoring

- Extract empty-scope helpers and cycle token computation (DRY/SRP)

### 🧪 Testing

- Add coverage for v0.16.0 changes (17 new tests)

## [0.15.11] - 2026-06-11

### 💼 Other

- Updated jeeves core

## [0.15.10] - 2026-05-30

### 🐛 Bug Fixes

- Defer synthesis_start until phase actually executes (#165)
- Externalize @karmaniverous/jeeves across service and openclaw packages (#167)
- Delta-aware child meta filtering in context package (#169)
- Distinguish unsynthesized delta children from non-delta (null vs undefined)

## [0.15.9] - 2026-05-29

### 🚀 Features

- *(service)* Add file logging support (#153)
- *(service)* AutoSeed parentDepth option (#152)
- Per-entity timeout overrides for synthesis phases (#122)
- *(service)* Inject ancestor meta context into synthesis (#158)
- *(service)* Emit ANNOUNCE_SKIP from synthesis workers (#148)

### 🐛 Bug Fixes

- *(service)* Periodic virtual rule re-registration (#117)
- *(service)* Prompt resolution and soft invalidation (#159)
- *(service)* Recompute invalidation on targeted trigger (#160)
- Address Gemini review — remove redundant register, reset 503 counter, eliminate meta mutation (#161)
- Decouple prompt staleness from invalidation cascade (#163)
- Lint errors and full docs sync with implementation
- Resolve export sort after merge of docs-sync branch

### 🔨 Refactoring

- *(core)* Shared endpoint catalog (#150)
- SOLID/DRY pass — extract helpers, fix endpoint semantics, derive schema keys
- *(service)* Simplify trigger persist — match scheduler Tier 2 pattern (#160)
- DRY pass — deduplicate invalidation result and preview logic
- Consolidate structureHash, add firstRun invalidator, remove dead scopeMtimeMax

### 📚 Documentation

- Remove ghost module references from orchestration guide

### 🧪 Testing

- Add ANNOUNCE_SKIP sentinel stripping coverage (#148)
- *(phaseState)* Add dedicated computeInvalidation coverage (#160)
- Strengthen invalidation coverage — criticChanged, prompt fallback, trivial assertion

### 🎨 Styling

- Fix

### ⚙️ Chores

- Update dependencies (jeeves-core 0.5.11, vitest 4.1.7, dotenvx 1.69.1)

### 💼 Other

- Updated core dependency
- Lintfix
- Updated core

## [0.15.8] - 2026-05-23

### 🐛 Bug Fixes

- Wire Tier 2 invalidation loop into scheduler (fixes #156)
- Add configurable tier2ScanLimit, move cache invalidation outside loop

## [0.15.7] - 2026-05-22

### 🐛 Bug Fixes

- Wire Tier 2 invalidation into scheduling path (fixes #154)
- Use getOwedPhase for Tier 2 change detection, remove redundant hash calc

## [0.15.6] - 2026-05-16

### 🐛 Bug Fixes

- Pin jeeves-meta-core dependency to ^0.1.1

## [0.15.5] - 2026-05-13

### 🚀 Features

- Phase 10 bundle — core package, git-cliff, contracts.tools, cleanup

### 🔨 Refactoring

- Hoist shared types and constants to core package for DRY
- Simplify GatewayExecutor details cast per review

### ⚙️ Chores

- Move changelog generation to after:bump hook
- Bump deps, standardize rollup build, align with jeeves-server

## [0.15.4] - 2026-05-05

### 🐛 Bug Fixes

- Add Fastify global request timeout (#133)
- Detect completed sessions via sessions_list in GatewayExecutor polling (#141)
- Startup readiness gate and heartbeat timeout (#131, #130)
- Skip architect invalidation on structure change for progressive metas, add large-scope sampling (#135)
- Apply Tier 1 cheap invalidation at tick time (#139)
- Replace legacy staleness selector with phase-state scheduler in routes (#137)
- Raise sessions_list limit and gate cache invalidation on execution

### 🔨 Refactoring

- [**breaking**] Remove legacy orchestration path (#138)
- SOLID/DRY pass across 0.16.0 touched code

### ⚡ Performance

- Cache listMetas result with 60s TTL (#132)

### 🧪 Testing

- Improve coverage for 0.16.0 touched code

### ⚙️ Chores

- Add npm publish safety net (.npmignore + gitignore *.local)
- Remove dead meta-config rule (#116)
- Convert rollup configs from mjs to ts (#103)

## [0.15.3] - 2026-05-03

### 🐛 Bug Fixes

- Instruct sub-agent to reply NO_REPLY instead of file path\n\nThe GatewayExecutor spawns sub-agent sessions for each synthesis phase.\nPreviously the task told the sub-agent to reply with the output file path,\nwhich leaked to the parent chat channel (user DMs). The executor\nalready reads output from the staged file on disk, so the chat reply\nserved no purpose.\n\nChange the OUTPUT DELIVERY instruction to reply with NO_REPLY, which\nOpenClaw treats as a silent acknowledgment and does not surface to chat.

### 💼 Other

- Updated jeeves-core

## [0.15.2] - 2026-04-22

### 💼 Other

- Updated jeeves core

## [0.15.1] - 2026-04-17

### 🐛 Bug Fixes

- Drop synthetic parent sessionKey from GatewayExecutor — spawn statelessly like runner

## [0.15.0] - 2026-04-17

### 🚀 Features

- Add phase-state machine foundation (Tasks #1-6, #11-13d)
- Rewrite scheduler for phase-aware tick and fix _synthesisCount
- Wire bootstrap to phase-state machine and override queue processing
- Wire phase-state orchestration into bootstrap + queue (Tasks #7-10)

### 🐛 Bug Fixes

- Resolve all verification gaps — queue automatic layer, abort _error, skipUnchanged bump, integration tests, e2e test, minor gaps
- Prevent abort race condition — runPhase skips persist when executor.aborted
- Address PR #126 review comments — wire currentPhase, remove redundant reads, use shared helpers

### 🔨 Refactoring

- Extract shared test fixtures and fix mock shapes in route tests

### 📚 Documentation

- Update service README for phase-state machine
- Update guides and changelogs for phase-state machine (Tasks #19a-19h)

### 🧪 Testing

- Add phase-state integration tests (Tasks #14-18)
- Strengthen test suite — add missing coverage and fix weak assertions

### 🎨 Styling

- Fix lint formatting — prettier and import sort

## [0.14.0] - 2026-04-16

### 🚀 Features

- Add _disabled flag and meta_update tool (#123, #124)

### 🔨 Refactoring

- PATCH route uses resolveMetaDir instead of full listMetas walk

### 📚 Documentation

- Update READMEs and skill for meta_update tool and _disabled flag

## [0.13.11] - 2026-04-15

### 💼 Other

- Updated jeeves-core

## [0.13.10] - 2026-04-13

### 🐛 Bug Fixes

- Normalize owner paths in /synthesize route (#120)

## [0.13.9] - 2026-04-13

### 🚀 Features

- Add H1 identification header and phase-specific labels to synthesis sessions

## [0.13.8] - 2026-04-12

### 🐛 Bug Fixes

- Isolate gateway invoke session per synthesis

## [0.13.7] - 2026-04-08

### 🐛 Bug Fixes

- Resolve 5 bugs (#112, #113, #114, #111, #104)
- Address PR review feedback

## [0.13.6] - 2026-04-08

No changes to this package.

## [0.13.5] - 2026-04-05

### 💼 Other

- Unhoisted jeeves

## [0.13.4] - 2026-04-05

### 💼 Other

- Hoisted jeeves

## [0.13.3] - 2026-04-05

### 🐛 Bug Fixes

- Consume core importMetaUrl, remove stale rollup configs, handle watcher 503 (fixes #109, #103, #102)

## [0.13.2] - 2026-04-05

### 🐛 Bug Fixes

- Correct prompt file paths for rollup bundle (fixes #107)

## [0.13.1] - 2026-04-05

### ⚙️ Chores

- Update dependencies (jeeves 0.5.3, eslint, vitest, rollup, etc.)

## [0.13.0] - 2026-04-03

### 🚀 Features

- Bump @karmaniverous/jeeves to ^0.5.1, Node >=22 (M1, M2)

### 🐛 Bug Fixes

- Meta-config rule glob matches both legacy and canonical config paths (H1)
- CLI commands use core getServiceUrl instead of hardcoded URL (H3)
- Use URL constructor for apiUrl, fix import sort in listMetas

### 🔨 Refactoring

- Export MAX_STALENESS_SECONDS and reuse in listMetas
- Replace local sleep with core sleepAsync, remove sleep.ts

### 📚 Documentation

- Refresh READMEs for canonical config path and current tool surface
- Fix guide asset paths, update meta-config match and remove host
- Export MAX_STALENESS_SECONDS so typedoc link resolves
- Sync all guides, skills, and READMEs with implementation

### 🧪 Testing

- Update service tests for host field removal
- Add tests for apiUrl helper and GatewayExecutor (spawn, timeout, abort)

### 🎨 Styling

- Fix prettier formatting on meta-config glob

### 💼 Other

- Remove dead host config field, getBindAddress() handles binding (H2)

## [0.12.4] - 2026-04-01

### 🐛 Bug Fixes

- Exclude .meta/ from isStale() mtime check (fixes #95)

## [0.12.3] - 2026-03-31

### 🚀 Features

- Integrate core 0.4.5 — add descriptor.run, fix start recursion

### ⚙️ Chores

- Integrate core 0.4.6 — remove init() workaround from descriptor.run
- Resolve merge conflicts with main, bump core to ^0.4.6

## [0.12.2] - 2026-03-30

### 🚀 Features

- Integrate core 0.4.5 — add descriptor.run, fix start recursion

## [0.12.1] - 2026-03-30

### 🐛 Bug Fixes

- Correct startCommand path in descriptor (dist/cli.js → dist/cli/jeeves-meta/index.js)

## [0.12.0] - 2026-03-30

### 🚀 Features

- Phase 1 — config migration, descriptor, bind address (M1, M2, M6)
- Phase 2 — config apply, status handler, queue management, archive watcher scan (M5, M5b, M7c)
- Phase 3 — service CLI + plugin toolset + plugin CLI (M3, M4, M7, M7b)

### 🔨 Refactoring

- Tighten SOLID and DRY in service routes

### 📚 Documentation

- Sync tools, guides, and READMEs with implementation
- Add front matter to guides (title + children pattern from jeeves-server)

### 🧪 Testing

- Add configHotReload coverage (12 tests)

### ⚙️ Chores

- Update dependencies — core ^0.4.4 (Zod 4), ESLint 10, knip 6, typedoc 0.28.18, typescript-eslint 8.57.2

## [0.11.3] - 2026-03-28

### 🐛 Bug Fixes

- Use path.posix.dirname on normalized paths for Linux compatibility
- Use character-class glob escaping instead of backslash escaping for Windows compatibility

## [0.11.2] - 2026-03-25

### 🐛 Bug Fixes

- Use character-class glob escaping instead of backslash (Windows-compatible)

## [0.11.1] - 2026-03-25

### 🐛 Bug Fixes

- Escape glob metacharacters in watcher walk paths, suppress completion for skipped entities, bump _generatedAt on empty-scope skip
- Use lock-staged write for empty-scope _generatedAt bump

## [0.11.0] - 2026-03-25

### 🚀 Features

- Differentiate STARTED (directory) and COMPLETED (meta.json) links in progress reports, add URL encoding
- Update timeout defaults to 180/360/240 based on operational data

### 🐛 Bug Fixes

- Pass phase to error progress events, skip empty-scope entities with no prior content

### ⚙️ Chores

- Remove stray rollup temp file

## [0.10.1] - 2026-03-25

### 🚀 Features

- Handlebars template compilation for prompts, progressive synthesis guidance (#77)
- Ship built-in default prompts, make defaultArchitect/defaultCritic optional in config

### 🐛 Bug Fixes

- Normalize watcher walk paths in getScopeFiles (#77)
- Externalize handlebars in rollup config
- Flatten CLI prompt copy dest to match import.meta.url resolution

### 📚 Documentation

- Sync all docs with built-in prompts, optional config, Handlebars templates

### 🧪 Testing

- Cover Handlebars escaping and template resolution in prompt builders

### 💼 Other

- Lintfix

## [0.10.0] - 2026-03-24

### 🚀 Features

- Thread pino logger through synthesis pipeline (#27)
- Convert orchestrator and route file I/O to async (#71)
- Link to meta.json in progress reports, support insider links (#37)
- Auto-generate _id on first synthesis, expand config hot-reload (#38, #32)
- Auto-seed policy with config-driven declarative meta creation (#72)
- Post-registration virtual rule verification (#36)

### 🐛 Bug Fixes

- NeverSynthesized filter checks lastSynthesized instead of Infinity
- MinimalLogger.warn signature in verify.ts (requires obj + msg args)

### 🔨 Refactoring

- Extract shared seed logic from route handler
- SOLID/DRY cleanup — extract summary, reduce duplication, async route handlers
- Address Gemini review — parallel prune, idiomatic dirname, clarify hot-reload

### 📚 Documentation

- Update all documentation to reflect v0.10.0 features (autoSeed, hot-reload, _id auto-gen)

### 🧪 Testing

- Add missing tests for computeSummary, routes (metas list, preview, status, unlock, synthesize)

## [0.9.0] - 2026-03-23

### 🚀 Features

- Add _crossRefs support (Phase 1, issue #63)

### 🔨 Refactoring

- DRY extraction for meta content reading and prompt section rendering

### 📚 Documentation

- Update READMEs and consumer skill for _crossRefs
- Update guides for _crossRefs (tools-reference, concepts)

## [0.8.0] - 2026-03-22

### 🐛 Bug Fixes

- Upgrade @karmaniverous/jeeves to ^0.3.0 and trim TOOLS.md meta section (#67)

## [0.7.0] - 2026-03-22

### 🚀 Features

- *(service)* Phase 2 - progressive state, timeout recovery, GET /config

### 🐛 Bug Fixes

- *(service)* Persist builder error to meta.json on non-timeout failure
- Standardise bind address, plugin configSchema naming, and defaults (#65)

### 🔨 Refactoring

- SOLID/DRY pass — extract finalizeCycle, deduplicate PLUGIN_ID and tool registration
- *(service)* Rename CLI validate command to config with alias

### 📚 Documentation

- Update skills, READMEs for v0.7.0 — 7 tools, _state, GET /config
- Sync all guides and READMEs with v0.7.0 implementation

### 🧪 Testing

- *(service)* Add 400 test for GET /config with invalid JSONPath
- *(service)* Add unit tests for finalizeCycle and timeoutRecovery

## [0.6.1] - 2026-03-19

### 🐛 Bug Fixes

- *(service)* Use unique session labels to prevent 'label already in use' errors
- *(service)* Gateway health probe path /api/status -> /status

## [0.6.0] - 2026-03-18

### 🐛 Bug Fixes

- Add tagPrefix to auto-changelog config for monorepo tags
- Surface watcher indexing state in /status, fix rulesRegistered false-negative (#43)

### 📚 Documentation

- Full documentation pass — PlantUML diagrams, sync with implementation

### ⚙️ Chores

- Fix all knip errors
- Update dependencies via ncu

## [0.5.0] - 2026-03-15

### 🐛 Bug Fixes

- Don't persist default prompts in _architect/_critic fields
- Exclude json and file blobs from meta-current frontmatter rendering
- Architect output must be plain markdown, not JSON; defensive parser for unwrapping

### 🔨 Refactoring

- Use package-directory for version resolution instead of manual walk

### 📚 Documentation

- Update READMEs, guides, comments to reflect walk-based discovery and health check

### 🧪 Testing

- Test coverage: add tests for buildMinimalNode, scope, mtimeFilter, readMetaJson, structureHash; fix scheduler mock
- Add retry exhaustion and 429 tests for HttpWatcherClient.walk (Gemini review)

### 💼 Other

- Phase 1: Foundation changes for v0.4.3 migration

- Change CLI default service name from 'JeevesMeta' to 'jeeves-meta'
- Add walk(globs: string[]): Promise<string[]> to WatcherClient interface
- Implement walk() method in HttpWatcherClient (POST to /walk endpoint)
- Add development task specification

Co-Authored-By: Claude Sonnet 4 <noreply@anthropic.com>
- Phase 1 + 2: Migration to watcher walk
- Phase 3: Dead code removal - drop scan, unregisterRules, walkFiles, paginatedScan
- Phase 4: Periodic watcher health check with rulesRegistered in /status
- Phase 5: Plugin rulesRegistered warning + cleanup stale exports
- Phase 6: Quality gate fixes - lint, typecheck, dead code cleanup
- Close review gaps: health check tests, plugin promptInjection tests, skill updates, stale JSDoc, spec isStale entry
- Extract mtime filter, remove unused node param from getDeltaFiles, fix stale JSDoc, remove TASK.md
- Extract buildMinimalNode to discovery module, reduce orchestrate.ts by 55 lines
- Extract readMetaJson utility, eliminate 5 duplicated JSON.parse(readFileSync) patterns
- Remove unused buildMinimalNode re-export from discovery index

## [0.4.2] - 2026-03-12

### 🐛 Bug Fixes

- Replace hardcoded version, workspace path, and port constants (#29)
- Exclude _* properties from meta-current frontmatter rendering

## [0.4.1] - 2026-03-12

### 🚀 Features

- File-based output staging, simplified progress messages
- Hybrid scan — filesystem walks for scope/delta/staleness, watcher for discovery (#28)
- Use glob frontmatter pattern for meta-current virtual rule
- Thread logger through synthesis pipeline (#27)
- Instruct builder to use PlantUML instead of ASCII art diagrams

### 🐛 Bug Fixes

- Fastify 5 logger — use loggerInstance instead of logger
- Watcher client timeout + executor content block parsing
- /status should be fast (remove expensive listMetas scan)
- Double-lock when targetPath matches stalest candidate
- Increase watcher client timeout to 30s
- Bound staleness for never-synthesized metas (Infinity → 1 year)
- Fetch token usage from session metadata, not message history
- Strict builder JSON prompt + robust multi-strategy parser
- Use human-readable generated_at in frontmatter
- Progress events use ownerPath, pretty-print token counts
- Generic output delivery instruction for all synthesis phases
- Strip .meta from progress paths at queue consumer level

### ⚡ Performance

- Skip full discovery scan for targeted synthesis

## [0.4.0] - 2026-03-11

### 🚀 Features

- Scaffold packages/service (Phase 1)
- Port all lib core modules to service (Phase 2)
- HTTP API route handlers (Phase 3)
- Synthesis queue (Phase 4)
- Croner-based scheduler (Phase 5)
- Progress reporter (Phase 7)
- Virtual rule registration + graceful shutdown (Phases 6 & 8)
- CLI completion (Phase 9)
- Wire service bootstrap + integration plumbing (Phase 11)
- Per-phase progress callbacks + lock staging, lib fully decoupled

### 🐛 Bug Fixes

- Revert @module tag cleanup, add tsdoc.json to service package
- Resolve all spec gaps — wire real data into routes, scheduler, status
- Resolve all 13 spec conformance gaps
- Resolve 11 spec conformance gaps (A-K)
- Path convention consistency, CLI service start, dependency health reporting
- Synthesis_complete event now includes cumulative tokens
- ProgressReporter uses shared config ref for reportChannel hot-reload
- ProgressReporter gateway payload uses 'args' not 'parameters'
- CLI validate command — POST→GET mismatch and dead --config code

### 🔨 Refactoring

- SOLID/DRY pass — extract shared utilities, remove duplication
- SOLID/DRY pass 2 — eliminate duplication across service
- SOLID/DRY pass 3 — eliminate redundant scan, fix archive path bug
- SOLID/DRY pass 4 — extract scope helpers, resolve meta dir

### 📚 Documentation

- Rewrite all READMEs and guides for service architecture
- Fix 6 inaccuracies found in validation pass

### 🧪 Testing

- Port lib test suite to service (Phase 2b)

### ⚙️ Chores

- Rename lib to jeeves-meta-lib, service to jeeves-meta
- Add release scripts to service package

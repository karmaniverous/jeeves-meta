# Changelog

All notable changes to this project will be documented in this file.

## [0.21.0] - 2026-12-25

### 🐛 Bug Fixes

- Refuse a release of a package that doesn't list the siblings it needs
- *(openclaw)* Keep connection guidance when the SDK has its own jeeves
- *(service)* Match pathPrefix from the start of the path
- *(service)* [**breaking**] Document that pathPrefix takes a full, case-sensitive path

GET /metas?pathPrefix= matches a directory's full path,
not text anywhere in a path. See packages/service/guides/migrating-to-0.24.md.


- *(service)* Redact secrets in the log and in config replies with redactConfig
- *(service)* Leave the config file's text out of the apply route's log

### 📚 Documentation

- *(openclaw)* Document the plugin config's properties
- Describe the queue's waiting layer as it works

### 🧪 Testing

- Remove tests that repeat a declaration or another test

### ⚙️ Chores

- Take the tooling and CI from repo-tools and karmaniverous/ci

### 📦 Dependencies

- *(deps)* Depend on @karmaniverous/jeeves ^0.18.0
- *(deps)* Take repo-tools 0.4.2
- *(deps)* Take jeeves-meta-core 0.8.0 and jeeves-meta-sdk 0.5.0

## [0.20.0] - 2026-12-21

### 📦 Dependencies

- *(deps)* Update dependencies within peer constraints; jeeves 0.17.2, watcher-sdk 0.6.0, rollup 5

### 💼 Other

- Updated core
- Updated sdk

## [0.19.0] - 2026-12-14

### 📦 Dependencies

- *(deps)* Update dependencies within peer ranges
- *(deps)* Depend on @karmaniverous/jeeves ^0.17.0 and jeeves-watcher-sdk ^0.5.0

### 💼 Other

- Sorted package.json
- Updated core
- Updated sdk

## [0.18.0] - 2026-12-08

### 🚀 Features

- *(core)* ListMetas errorCode and preview inputStatus edit fields
- *(openclaw)* Meta_list filters by errorCode
- *(service)* [**breaking**] EmptyBriefRetries, hourly schedule and the new phaseEnd default

an instance without a configured schedule now runs hourly
instead of every 30 minutes. See packages/service/guides/migrating-to-0.21.md.


- *(service)* The builder may decline an unchanged brief
- *(service)* A sequence guard holds the metas a sequence runs on
- *(service)* Abort and shutdown stop the whole sequence

### 🐛 Bug Fixes

- *(changelog)* Give dependency-only releases a section (#252)
- *(changelog)* Stop listing release-it's release commits (#252)
- *(changelog)* Hide only release-it's release commits; say when a release changed nothing (review)
- *(service)* Every phase write refreshes the meta list; C1 docs
- *(service)* /preview names a lifted rejection (review)
- *(service)* /preview names every owed architect's reason (review)
- *(service)* /preview names an architect left pending, not a retry (review)
- *(service)* The hot-reload runtime warns about metaArchiveProperty (review)
- *(service)* The runner writes only under its lock; baselines from sequence start; current from the start (review)
- *(service)* The runner waits for an in-process lock holder (Q74)
- *(service)* Each phase reads meta.json under the lock; the lock wait observes abort and staging (review)

### 🔨 Refactoring

- *(service)* Drop two dead branches; bring the docs in step
- *(service)* Review nits: dead staleness helper, logged failures, derived type, docs
- Review nits on the watcher client, meta_list and tests (review)

### 📚 Documentation

- *(skill)* PhaseState in API output, report-channel exclusion, rule re-registration and plugin isolation (#241, #223)
- *(skill)* Seed and disable a report channel meta; say which phaseState to read (review)
- *(skill)* Disable every meta in the report channel's archive; keep autoSeed out of it (review)
- Migrating-to-0.21.md with PR B's items; scheduling and config docs follow
- Invalidation triggers, delta files and cross-ref freshness follow 0.21's change detection
- *(service)* The pending reason covers a manual trigger's lift (review)
- Archives without the meta-archive rule
- A full cycle per tick and per trigger, the catch-up tick and stats

### 🧪 Testing

- *(skill)* The report-channel procedure, phaseState naming, re-registration and plugin isolation (review)
- *(skill)* Pin the requirement statements, not only their keywords (review)
- *(skill)* Name the offending lines; allow meta._phaseState only where meta_detail is described (review)

### ⚙️ Chores

- *(release)* Guard sibling ranges before each release (#230)
- Updated core
- Updated sdk

### 📦 Dependencies

- *(deps)* Jeeves ^0.13.0 and jeeves-watcher-sdk ^0.4.3 (#256)

### 💼 Other

- Removed cross-env

## [0.17.1] - 2026-11-23

### 📦 Dependencies

- *(deps)* Jeeves 0.11.1 with jeeves-watcher-sdk 0.4.2, patch/minor updates

### 💼 Other

- Updated core
- Updated sdk

## [0.17.0] - 2026-11-14

### 🚀 Features

- *(openclaw)* Custom tools on the SDK (T10)
- *(service)* GET /status answers 200 'starting' during start-up

### 📚 Documentation

- [**breaking**] Catalog, SDK, error codes and migration guide (T11)

error responses use Fastify's standard body with META_* codes, malformed requests answer 400 FST_ERR_VALIDATION, and Node >=24.22.2 is required. See packages/service/guides/migrating-to-0.20.md.



### 🧪 Testing

- T12 review fixes

### ⚙️ Chores

- Adopt @karmaniverous/jeeves 0.8.0
- *(skills)* Trim jeeves-meta skill description to 160 chars or less
- [**breaking**] Jeeves 0.11.0 and Node >=24.22.2 (T2)

Node >=24.22.2 is required, and the two config error bodies above changed shape. See packages/service/guides/migrating-to-0.20.md.



### 💼 Other

- Updated dependencies
- Updated core
- Updated sdk dependency
- Updated core
- Updated core
- Updated sdk

## [0.16.0] - 2026-10-14

### 🚀 Features

- *(service)* Send a jeeves-server machine key to resolve-path (#226)

### 🐛 Bug Fixes

- *(release)* GitHub release notes and changelog use the new version tag

### 🔧 Build & CI

- Tag-aware changelog and release notes, <package>@<version> release names (#224, #225)

### ⚙️ Chores

- Update @karmaniverous/jeeves to 0.7.0 and dependencies

### 💼 Other

- Updated core

## [0.15.0] - 2026-09-29

### 🚀 Features

- *(openclaw)* [**breaking**] Standard OpenClaw plugin on jeeves core 0.6.0 with lazy configRoot

the jeeves-meta-openclaw install/uninstall CLI is gone; install with
`jeeves install` or `openclaw plugins install`. The plugin no longer writes a
## Meta section to TOOLS.md; use meta_status / meta_list for live state.


- *(openclaw)* Pass lazy apiUrl to createPluginToolset (core 0.6.0-4)
- *(service)* [**breaking**] Remove unused public library API

the @karmaniverous/jeeves-meta package no longer exports a
public library API. It was unused: no ecosystem consumer imports it (shared
schemas/types/constants come from @karmaniverous/jeeves-meta-core). The
package ships only the jeeves-meta service and CLI.


- [**breaking**] Move service to @karmaniverous/jeeves 0.6.0-4; approve lefthook scripts

META_COMPONENT in @karmaniverous/jeeves-meta-core no longer
has sectionId or dependencies.



### 🐛 Bug Fixes

- *(openclaw)* Gate only tools that read configRoot
- *(release)* Use --github.preRelease for release-it 21
- *(service)* Tests read prompts and core from source, not dist
- *(openclaw)* Emit prettier-formatted openclaw.plugin.json from generate-schema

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
- *(release)* Prettier-format openclaw.plugin.json after bump

### 📦 Dependencies

- *(deps)* Ncu --peer (keep @karmaniverous/jeeves pinned)
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-6
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-7
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-8
- *(deps)* Pin @karmaniverous/jeeves 0.6.0-9

### 💼 Other

- Updated jeeves

## [0.14.0] - 2026-06-27

### 🐛 Bug Fixes

- Address copilot review comments (#211)

### 🔨 Refactoring

- Generate plugin configSchema from Zod

### 📚 Documentation

- Sync guides, SKILL.md, and migration instructions with #210 and PR #248 changes

## [0.13.3] - 2026-06-25

### 🐛 Bug Fixes

- Batch resolve #204, #206, #207, #208

### 💼 Other

- Updated core

## [0.13.2] - 2026-06-24

### 🚀 Features

- Release 0.17.0 batch (#178, #185, #187, #188, #190, #191, #192, #193, #202, #203)

### 🔨 Refactoring

- SOLID/DRY pass — extract formatAge, fix staging retry semantics, hoist nonFreshStatuses

### 🧪 Testing

- Validate coverage and documentation sync

### 💼 Other

- Updated core

## [0.13.1] - 2026-06-23

### 🐛 Bug Fixes

- Batch fixes #179, #184, #194, #199, #200

## [0.13.0] - 2026-06-17

### 🚀 Features

- Delegate subagent timeout to gateway lifecycle (#197)

### 💼 Other

- Updated core

## [0.12.8] - 2026-06-11

### 💼 Other

- Updated jeeves core

## [0.12.7] - 2026-05-30

### 🐛 Bug Fixes

- Externalize @karmaniverous/jeeves across service and openclaw packages (#167)
- Also externalize @karmaniverous/jeeves-meta-core in openclaw plugin

## [0.12.6] - 2026-05-29

### 🚀 Features

- Per-entity timeout overrides for synthesis phases (#122)

### 🐛 Bug Fixes

- *(plugin)* Treat watcher 503 as transient with backoff (#102)
- Address Gemini review — remove redundant register, reset 503 counter, eliminate meta mutation (#161)
- Lint errors and full docs sync with implementation

### 🔨 Refactoring

- *(core)* Shared endpoint catalog (#150)
- SOLID/DRY pass — extract helpers, fix endpoint semantics, derive schema keys

### 📚 Documentation

- Sync preview response with inputStatus and architectInvalidators

### ⚙️ Chores

- Update dependencies (jeeves-core 0.5.11, vitest 4.1.7, dotenvx 1.69.1)

### 💼 Other

- Updated core dependency
- Updated core

## [0.12.5] - 2026-05-16

### 🐛 Bug Fixes

- Pin jeeves-meta-core dependency to ^0.1.1

## [0.12.4] - 2026-05-13

### 🚀 Features

- Phase 10 bundle — core package, git-cliff, contracts.tools, cleanup

### 🔨 Refactoring

- Hoist shared types and constants to core package for DRY

### ⚙️ Chores

- Move changelog generation to after:bump hook
- Bump deps, standardize rollup build, align with jeeves-server

## [0.12.3] - 2026-05-05

### ⚙️ Chores

- Add npm publish safety net (.npmignore + gitignore *.local)
- Convert rollup configs from mjs to ts (#103)

## [0.12.2] - 2026-05-03

### 💼 Other

- Updated jeeves-core

## [0.12.1] - 2026-04-22

### 💼 Other

- Updated jeeves core

## [0.12.0] - 2026-04-17

### 🚀 Features

- Update plugin tools and TOOLS.md for phase-state machine (Tasks #18a-18b)

### 📚 Documentation

- Update SKILL.md for phase-state machine awareness
- Add phase-state machine and troubleshooting guidance to SKILL.md
- Update SKILL.md gotchas for phase-per-tick and backoff behavior
- Update SKILL.md endpoints table and queue description
- Update guides and changelogs for phase-state machine (Tasks #19a-19h)

### 🧪 Testing

- Add phase-state integration tests (Tasks #14-18)

## [0.11.0] - 2026-04-16

### 🚀 Features

- Add _disabled flag and meta_update tool (#123, #124)

### 📚 Documentation

- Update READMEs and skill for meta_update tool and _disabled flag

## [0.10.7] - 2026-04-15

### 💼 Other

- Updated jeeves-core

## [0.10.6] - 2026-04-08

### 🐛 Bug Fixes

- Resolve 5 bugs (#112, #113, #114, #111, #104)

## [0.10.5] - 2026-04-08

No changes to this package.

## [0.10.4] - 2026-04-05

### 💼 Other

- Unhoisted jeeves

## [0.10.3] - 2026-04-05

### 💼 Other

- Hoisted jeeves

## [0.10.2] - 2026-04-05

### 🐛 Bug Fixes

- Consume core importMetaUrl, remove stale rollup configs, handle watcher 503 (fixes #109, #103, #102)

## [0.10.1] - 2026-04-05

### 🧪 Testing

- Tighten assertions per Gemini review feedback

### ⚙️ Chores

- Update dependencies (jeeves 0.5.3, eslint, vitest, rollup, etc.)

## [0.10.0] - 2026-04-03

### 🚀 Features

- Bump @karmaniverous/jeeves to ^0.5.1, Node >=22 (M1, M2)
- Wire gatewayUrl for cleanup escalation, use getPackageVersion (M4, H4)

### 🔨 Refactoring

- Adopt core fetchJson/postJson in MetaServiceClient (H6)

### 📚 Documentation

- Refresh READMEs for canonical config path and current tool surface
- Fix guide asset paths, update meta-config match and remove host
- Sync all guides, skills, and READMEs with implementation

## [0.9.3] - 2026-04-02

### 🐛 Bug Fixes

- Align StatusResponse with actual /status shape, add run stub to descriptor

## [0.9.2] - 2026-03-31

### 🚀 Features

- Integrate core 0.4.5 — add descriptor.run, fix start recursion

### ⚙️ Chores

- Integrate core 0.4.6 — remove init() workaround from descriptor.run
- Resolve merge conflicts with main, bump core to ^0.4.6

## [0.9.1] - 2026-03-30

### 🚀 Features

- Integrate core 0.4.5 — add descriptor.run, fix start recursion

## [0.9.0] - 2026-03-30

### 🚀 Features

- Phase 1 — config migration, descriptor, bind address (M1, M2, M6)
- Phase 2 — config apply, status handler, queue management, archive watcher scan (M5, M5b, M7c)
- Phase 3 — service CLI + plugin toolset + plugin CLI (M3, M4, M7, M7b)

### 🐛 Bug Fixes

- Handle invalid JSON in crossRefs parameter (PR review feedback)

### 📚 Documentation

- Sync tools, guides, and READMEs with implementation
- Add front matter to guides (title + children pattern from jeeves-server)

### ⚙️ Chores

- Update dependencies — core ^0.4.4 (Zod 4), ESLint 10, knip 6, typedoc 0.28.18, typescript-eslint 8.57.2

## [0.8.3] - 2026-03-28

No changes to this package.

## [0.8.2] - 2026-03-25

No changes to this package.

## [0.8.1] - 2026-03-25

### 📚 Documentation

- Sync all docs with built-in prompts, optional config, Handlebars templates

## [0.8.0] - 2026-03-24

### 📚 Documentation

- Update all documentation to reflect v0.10.0 features (autoSeed, hot-reload, _id auto-gen)

## [0.7.0] - 2026-03-23

### 🚀 Features

- Add _crossRefs support (Phase 1, issue #63)

### 🐛 Bug Fixes

- Repair interrupted numbered list in SKILL.md (Gemini review)

### 📚 Documentation

- Update READMEs and consumer skill for _crossRefs
- Update guides for _crossRefs (tools-reference, concepts)

## [0.6.0] - 2026-03-22

### 🐛 Bug Fixes

- Upgrade @karmaniverous/jeeves to ^0.3.0 and trim TOOLS.md meta section (#67)

## [0.5.0] - 2026-03-22

### 🚀 Features

- *(openclaw)* Adopt core SDK v0.2.0 - Phase 1
- *(openclaw)* Add meta_seed, meta_unlock, meta_config tools

### 🐛 Bug Fixes

- *(service)* Persist builder error to meta.json on non-timeout failure
- Standardise bind address, plugin configSchema naming, and defaults (#65)

### 🔨 Refactoring

- SOLID/DRY pass — extract finalizeCycle, deduplicate PLUGIN_ID and tool registration

### 📚 Documentation

- Update skills, READMEs for v0.7.0 — 7 tools, _state, GET /config
- Sync all guides and READMEs with v0.7.0 implementation

### 🧪 Testing

- *(openclaw)* Add promptInjection tests for 7-tool set

## [0.4.1] - 2026-03-19

### 🐛 Bug Fixes

- *(openclaw)* Bundle @karmaniverous/jeeves instead of externalizing
- *(openclaw)* Update @karmaniverous/jeeves to 0.1.3 (inlined content files)
- *(openclaw)* Use core resolveWorkspacePath from @karmaniverous/jeeves v0.1.4
- *(openclaw)* Update @karmaniverous/jeeves to 0.1.5 (workspace path fallback fix)
- *(openclaw)* Update jeeves to 0.1.6, add servicePackage/pluginPackage fields

## [0.4.0] - 2026-03-18

### 🚀 Features

- *(openclaw)* Adopt @karmaniverous/jeeves v0.1.0 for TOOLS.md management

### 🐛 Bug Fixes

- Add tagPrefix to auto-changelog config for monorepo tags
- Surface watcher indexing state in /status, fix rulesRegistered false-negative (#43)
- *(openclaw)* Derive plugin version from package.json instead of hard-coding

### 🔨 Refactoring

- *(openclaw)* Adopt createAsyncContentCache from @karmaniverous/jeeves v0.1.1
- *(openclaw)* Resolve SOLID/DRY violations
- *(openclaw)* Resolve SOLID/DRY violations
- *(openclaw)* Address Gemini review — add resolvePath to PluginApi

### 📚 Documentation

- Full documentation pass — PlantUML diagrams, sync with implementation

### 🧪 Testing

- *(openclaw)* Add serviceCommands tests, trim trivial helper tests

### 🎨 Styling

- Fix prettier formatting in promptInjection test

### ⚙️ Chores

- *(openclaw)* Fix knip warnings — un-export unused PLUGIN_ID, ToolMeta, MetaServiceConfig
- Update dependencies via ncu

### 💼 Other

- Remove cumulative token usage from TOOLS injection (not actionable for agent)

## [0.3.0] - 2026-03-15

### 📚 Documentation

- Update READMEs, guides, comments to reflect walk-based discovery and health check

### 💼 Other

- Phase 5: Plugin rulesRegistered warning + cleanup stale exports
- Close review gaps: health check tests, plugin promptInjection tests, skill updates, stale JSDoc, spec isStale entry

## [0.2.0] - 2026-03-11

### 🚀 Features

- Make meta_trigger fire-and-forget
- Progress reporter (Phase 7)
- Plugin conversion to thin HTTP client (Phase 10)

### 🐛 Bug Fixes

- Revert @module tag cleanup, add tsdoc.json to service package
- Resolve all spec gaps — wire real data into routes, scheduler, status
- Resolve 11 spec conformance gaps (A-K)
- Plugin items→metas array name mismatch + spec updates
- Path convention consistency, CLI service start, dependency health reporting
- UpsertMetaSection handles duplicate ## Meta sections
- Plugin manifest configSchema and TOOLS.md bootstrapping prompts

### 🔨 Refactoring

- Rename synth types/rules/payload to meta
- Rename synth_* tools to meta_*

### 📚 Documentation

- Rewrite all READMEs and guides for service architecture
- Fix 6 inaccuracies found in validation pass
- Comprehensive SKILL.md validation and expansion
- SKILL.md validation pass 2 — 6 inaccuracies fixed
- SKILL.md validation pass 3 — accuracy and completeness

## [0.1.5] - 2026-03-10

### 🚀 Features

- Configurable meta property shape (Phase 7m)

### 🔨 Refactoring

- DRY and robustness pass

### 📚 Documentation

- Rewrite SKILL.md admin sections for current architecture
-  docs: add path parameter to synth_preview in SKILL.md

## [0.1.4] - 2026-03-10

No changes to this package.

## [0.1.3] - 2026-03-10

### 🐛 Bug Fixes

- Consolidate meta listing + dedupe in lib

## [0.1.2] - 2026-03-10

### 🚀 Features

- Virtual rules use configurable domain tags from metaProperty/metaArchiveProperty

### 🔨 Refactoring

- Plugin tools and prompt injection use config-based discovery and domain filter
- Add targetPath to orchestrate, remove globMetas/ensureMetaJson/watchPaths

### ⚙️ Chores

- Lint fixes and remove deprecated warnings after watcher discovery refactor

## [0.1.1] - 2026-03-09

### 🐛 Bug Fixes

- SKILL.md bootstrap with global install, remove duplicate shebang

## [0.1.0] - 2026-03-09

### 🚀 Features

- Phase 7 - OpenClaw plugin with synth tools
- Virtual rules + synth_trigger + GatewayExecutor
- *(openclaw)* Add installer CLI + tests; fix plugin metadata
- TOOLS.md disk writer and prompt injection (#5) ([#5](https://github.com/karmaniverous/jeeves-meta/pull/5))
- Bundle jeeves-meta skill with plugin build (#6) ([#6](https://github.com/karmaniverous/jeeves-meta/pull/6))
- Library CLI with config loader and 10 commands (#8) ([#8](https://github.com/karmaniverous/jeeves-meta/pull/8))
- Replace synth-config template with declarative render (#9) ([#9](https://github.com/karmaniverous/jeeves-meta/pull/9))
- Migrate synth_list from filesystem glob to watcher_scan (#10) ([#10](https://github.com/karmaniverous/jeeves-meta/pull/10))

### 🐛 Bug Fixes

- Fix all spec-vs-implementation gaps (round 2)

Code:
- batchSize loop: orchestrate() now runs up to batchSize cycles
- synth_list TODO: marked for watcher_scan migration (P2)

Spec fixes:
- Step 4 garbled text removed
- Prerequisites §10: POST /scan → ✅ Shipped
- Design decision numbering: 35-42 renumbered to 43-50 (collision)
- orchestrate return type: void → OrchestrateResult
- WatcherClient: registerRule → registerRules (plural)
- Package tree: subdirectories → flat files
- §5 staleness: clarified timestamp-based computation
- engine.synthesize(path) → synthesizePath(path)
- _synthesisCount: default(0) → optional (matches impl)
- Round 3 spec/impl alignment
- Round 4 gaps + architect self-reference
- Round 5 — structure hash scoping + SKILL.md + preview pagination
- Type SynthEntity, resolve all lint/tsdoc warnings, clean knip findings
- Use shared computeEffectiveStaleness in synth_list (#2) ([#2](https://github.com/karmaniverous/jeeves-meta/pull/2))
- Add outDir to CLI rollup builds for clean-build compatibility
- Clean up knip configs in both packages

### 🔨 Refactoring

- Move GatewayExecutor from plugin to lib package (#1) ([#1](https://github.com/karmaniverous/jeeves-meta/pull/1))
- Simplify plugin config — configPath drives everything (#3) ([#3](https://github.com/karmaniverous/jeeves-meta/pull/3))
- Normalize paths with shared normalizePath utility (#4) ([#4](https://github.com/karmaniverous/jeeves-meta/pull/4))
- SOLID/DRY pass across entire codebase (#11) ([#11](https://github.com/karmaniverous/jeeves-meta/pull/11))

### 📚 Documentation

- Add TypeDoc setup, READMEs, guides, and PlantUML diagrams
- Move changelogs to package level
- Full documentation pass — sync all docs with implementation (#13) ([#13](https://github.com/karmaniverous/jeeves-meta/pull/13))

### ⚙️ Chores

- Scaffold monorepo from jeeves-watcher template
- Rename jeeves-synth to jeeves-meta everywhere

### 💼 Other

- Resolve spec-vs-implementation gaps

- createSynthEngine factory API (Gap 1)
- synth-config.hbs template for virtual rule 3 (Gap 2)
- skill/SKILL.md consumer documentation (Gap 3)
- @file: config resolution via configLoader (Gap 6)
- paginatedScan for exhaustive scope enumeration (Gap 7)
- isStale watcher verification in orchestrate (Gap 9)
- archive history section in architect prompt (Gap 10)
- fix orchestrate tests for new isStale + pagination
- Implement dev plan gaps: token tracking, tool refactor, scope condensation

SynthExecutor.spawn() now returns SynthSpawnResult { output, tokens? }
instead of bare string. Token counts flow through orchestrate() into
meta.json as _architectTokens/_builderTokens/_criticTokens with
exponential moving averages (_*TokensAvg, decay 0.3).

Plugin tools refactored:
- synth_list replaces synth_status + synth_entities (summary + projection)
- synth_detail: single meta with field projection + optional archive history
- Fixed hardcoded depthWeight: 1 bug in staleness calculations

Other changes:
- batchSize config option (default 1)
- condenseScopeFiles: glob-like summaries instead of raw file listings
- EMA helper module
- Enriched virtual rule 1 with token + synthesis count fields
- GatewayExecutor returns SynthSpawnResult
- Added env.local.template

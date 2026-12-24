# Changelog

All notable changes to this project will be documented in this file.

## [0.8.0] - 2026-12-24

### 🐛 Bug Fixes

- *(service)* Match pathPrefix from the start of the path
- *(service)* [**breaking**] Document that pathPrefix takes a full, case-sensitive path

GET /metas?pathPrefix= matches a directory's full path,
not text anywhere in a path. See packages/service/guides/migrating-to-0.24.md.



### 📚 Documentation

- *(core)* Document every exported property
- Correct the property comments that didn't match the code
- Say the same about _generatedAt and start-up everywhere

### ⚙️ Chores

- Take the tooling and CI from repo-tools and karmaniverous/ci

### 📦 Dependencies

- *(deps)* Depend on @karmaniverous/jeeves ^0.18.0
- *(deps)* Take repo-tools 0.4.2

## [0.7.0] - 2026-12-21

### 📦 Dependencies

- *(deps)* Update dependencies within peer constraints; jeeves 0.17.2, watcher-sdk 0.6.0, rollup 5

## [0.6.0] - 2026-12-14

### 📦 Dependencies

- *(deps)* Update dependencies within peer ranges
- *(deps)* Depend on @karmaniverous/jeeves ^0.17.0 and jeeves-watcher-sdk ^0.5.0

### 💼 Other

- Removed cross-env

## [0.5.0] - 2026-12-08

### 🚀 Features

- *(core)* ListMetas errorCode and preview inputStatus edit fields
- *(service)* [**breaking**] POST /synthesize answers 404, persists detection, lifts rejection

`POST /synthesize` with a path that has no meta.json
answers 404 META_NOT_FOUND instead of 202; see
packages/service/guides/migrating-to-0.21.md.


- *(service)* [**breaking**] Drop the meta-archive rule; deprecate metaArchiveProperty

archive snapshots are no longer tagged by a meta-archive
watcher rule, and metaArchiveProperty is ignored. See
packages/service/guides/migrating-to-0.21.md.



### 🐛 Bug Fixes

- *(changelog)* Give dependency-only releases a section (#252)
- *(changelog)* Stop listing release-it's release commits (#252)
- *(changelog)* Hide only release-it's release commits; say when a release changed nothing (review)

### 📦 Dependencies

- *(deps)* Jeeves ^0.13.0 and jeeves-watcher-sdk ^0.4.3 (#256)

## [0.4.1] - 2026-11-23

### 📦 Dependencies

- *(deps)* Jeeves 0.11.1 with jeeves-watcher-sdk 0.4.2, patch/minor updates

## [0.4.0] - 2026-11-14

### 🚀 Features

- *(core)* META_CATALOG, metaHealthSchema and META_ERROR_CODES (T4)
- *(core)* Committed OpenAPI 3.1 document (T5)
- *(service)* [**breaking**] Routes on META_CATALOG with standard errors (T6)

error replies use Fastify's standard body { statusCode, code, error, message } with META_* codes, and malformed requests answer 400 FST_ERR_VALIDATION instead of 500. See packages/service/guides/migrating-to-0.20.md.


- *(openclaw)* Custom tools on the SDK (T10)
- *(service)* GET /status answers 200 'starting' during start-up

### 📚 Documentation

- [**breaking**] Catalog, SDK, error codes and migration guide (T11)

error responses use Fastify's standard body with META_* codes, malformed requests answer 400 FST_ERR_VALIDATION, and Node >=24.22.2 is required. See packages/service/guides/migrating-to-0.20.md.



### ⚙️ Chores

- [**breaking**] Jeeves 0.11.0 and Node >=24.22.2 (T2)

Node >=24.22.2 is required, and the two config error bodies above changed shape. See packages/service/guides/migrating-to-0.20.md.



### 💼 Other

- Updated dependencies
- Updated dependencies

## [0.3.0] - 2026-10-14

### 🚀 Features

- [**breaking**] Move service to @karmaniverous/jeeves 0.6.0-4; approve lefthook scripts

META_COMPONENT in @karmaniverous/jeeves-meta-core no longer
has sectionId or dependencies.



### 🐛 Bug Fixes

- *(release)* Use --github.preRelease for release-it 21
- *(release)* GitHub release notes and changelog use the new version tag

### 🔧 Build & CI

- Update root package-lock in release-it after:bump hook
- Tag-aware changelog and release notes, <package>@<version> release names (#224, #225)

### ⚙️ Chores

- Update @karmaniverous/jeeves to 0.7.0 and dependencies

### 📦 Dependencies

- *(deps)* Ncu --peer (keep @karmaniverous/jeeves pinned)

## [0.2.2] - 2026-06-25

### 🐛 Bug Fixes

- Batch resolve #204, #206, #207, #208

## [0.2.1] - 2026-06-24

### 🚀 Features

- Release 0.17.0 batch (#178, #185, #187, #188, #190, #191, #192, #193, #202, #203)

### 🐛 Bug Fixes

- Abort check in staging retry loop, accurate updateMeta description (copilot review)

## [0.2.0] - 2026-06-17

### 🚀 Features

- Delegate subagent timeout to gateway lifecycle (#197)

## [0.1.3] - 2026-05-29

### 🐛 Bug Fixes

- Lint errors and full docs sync with implementation

### 🔨 Refactoring

- DRY pass — deduplicate invalidation result and preview logic

### ⚙️ Chores

- Update dependencies (jeeves-core 0.5.11, vitest 4.1.7, dotenvx 1.69.1)

### 💼 Other

- Updated core dependency

## [0.1.2] - 2026-05-28

### 🔨 Refactoring

- *(core)* Shared endpoint catalog (#150)

## [0.1.1] - 2026-05-13

### 🚀 Features

- Phase 10 bundle — core package, git-cliff, contracts.tools, cleanup

### 🔨 Refactoring

- Hoist shared types and constants to core package for DRY

### ⚙️ Chores

- Bump deps, standardize rollup build, align with jeeves-server

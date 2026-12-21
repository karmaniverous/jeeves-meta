# Changelog

All notable changes to this project will be documented in this file.

## [0.7.0] - 2026-12-21

### 📦 Dependencies

- *(deps)* Update dependencies within peer constraints; jeeves 0.17.2, watcher-sdk 0.6.0, rollup 5
## [0.6.0] - 2026-12-14

### 💼 Other

- Removed cross-env

### 📦 Dependencies

- *(deps)* Update dependencies within peer ranges
- *(deps)* Depend on @karmaniverous/jeeves ^0.17.0 and jeeves-watcher-sdk ^0.5.0
## [0.5.0] - 2026-12-08

### 🚀 Features

- *(core)* ListMetas errorCode and preview inputStatus edit fields
- *(service)* [**breaking**] POST /synthesize answers 404, persists detection, lifts rejection
- *(service)* [**breaking**] Drop the meta-archive rule; deprecate metaArchiveProperty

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

No changes to this package.
## [0.4.0-1] - 2026-11-14

### 🚀 Features

- *(service)* GET /status answers 200 'starting' during start-up

### 💼 Other

- Updated dependencies
## [0.4.0-0] - 2026-11-13

### 🚀 Features

- *(core)* META_CATALOG, metaHealthSchema and META_ERROR_CODES (T4)
- *(core)* Committed OpenAPI 3.1 document (T5)
- *(service)* [**breaking**] Routes on META_CATALOG with standard errors (T6)
- *(openclaw)* Custom tools on the SDK (T10)

### 💼 Other

- Updated dependencies

### 📚 Documentation

- [**breaking**] Catalog, SDK, error codes and migration guide (T11)

### ⚙️ Miscellaneous Tasks

- [**breaking**] Jeeves 0.11.0 and Node >=24.22.2 (T2)
## [0.3.0] - 2026-10-14

### 🚀 Features

- [**breaking**] Move service to @karmaniverous/jeeves 0.6.0-4; approve lefthook scripts

### 🐛 Bug Fixes

- *(release)* Use --github.preRelease for release-it 21
- *(release)* GitHub release notes and changelog use the new version tag

### 💼 Other

- Update root package-lock in release-it after:bump hook

### ⚙️ Miscellaneous Tasks

- Update @karmaniverous/jeeves to 0.7.0 and dependencies
- Tag-aware changelog and release notes, <package>@<version> release names (#224, #225)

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

### 💼 Other

- Updated core dependency

### 🚜 Refactor

- DRY pass — deduplicate invalidation result and preview logic

### ⚙️ Miscellaneous Tasks

- Update dependencies (jeeves-core 0.5.11, vitest 4.1.7, dotenvx 1.69.1)
## [0.1.2] - 2026-05-28

### 🚜 Refactor

- *(core)* Shared endpoint catalog (#150)
## [0.1.1] - 2026-05-13

### 🚀 Features

- Phase 10 bundle — core package, git-cliff, contracts.tools, cleanup

### 🚜 Refactor

- Hoist shared types and constants to core package for DRY

### ⚙️ Miscellaneous Tasks

- Bump deps, standardize rollup build, align with jeeves-server

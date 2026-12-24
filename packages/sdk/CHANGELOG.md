# Changelog

All notable changes to this project will be documented in this file.

## [0.5.0] - 2026-12-24

### 🐛 Bug Fixes

- Refuse a release of a package that doesn't list the siblings it needs

### ⚙️ Chores

- Take the tooling and CI from repo-tools and karmaniverous/ci

### 📦 Dependencies

- *(deps)* Depend on @karmaniverous/jeeves ^0.18.0
- *(deps)* Take repo-tools 0.4.2
- *(deps)* Take @karmaniverous/jeeves-meta-core 0.8.0

## [0.4.0] - 2026-12-21

### 📦 Dependencies

- *(deps)* Update dependencies within peer constraints; jeeves 0.17.2, watcher-sdk 0.6.0, rollup 5

### 💼 Other

- Updated core

## [0.3.0] - 2026-12-14

### 📦 Dependencies

- *(deps)* Update dependencies within peer ranges
- *(deps)* Depend on @karmaniverous/jeeves ^0.17.0 and jeeves-watcher-sdk ^0.5.0

### 💼 Other

- Removed cross-env
- Sorted package.json
- Updated core

## [0.2.0] - 2026-12-08

### 🚀 Features

- *(service)* [**breaking**] Status surfaces take owedPhase from the rule; errorCode

`GET /metas` items carry `errorCode`, and their
`owedPhase` follows the owed-phase rule; see
packages/service/guides/migrating-to-0.21.md.



### 🐛 Bug Fixes

- *(changelog)* Give dependency-only releases a section (#252)
- *(changelog)* Stop listing release-it's release commits (#252)
- *(changelog)* Hide only release-it's release commits; say when a release changed nothing (review)

### ⚙️ Chores

- *(release)* Guard sibling ranges before each release (#230)
- Updated core

### 📦 Dependencies

- *(deps)* Jeeves ^0.13.0 and jeeves-watcher-sdk ^0.4.3 (#256)

## [0.1.1] - 2026-11-23

### 📦 Dependencies

- *(deps)* Jeeves 0.11.1 with jeeves-watcher-sdk 0.4.2, patch/minor updates

### 💼 Other

- Updated core

## [0.1.0] - 2026-11-14

### 🚀 Features

- *(sdk)* @karmaniverous/jeeves-meta-sdk (T8)
- *(service)* GET /status answers 200 'starting' during start-up

### 💼 Other

- Updated dependencies
- Updated core
- Updated core
- Updated core

---
title: Virtual Rules
---

# Virtual Rules

The jeeves-meta **service** registers one virtual inference rule with jeeves-watcher at startup. The plugin does not register rules.

## meta-current

Matches: `**/.meta/meta.json`

Indexes live synthesis files with configurable domain tags and extracted fields:

- `meta_id`, `meta_steer`, `meta_depth`, `meta_emphasis`
- `meta_synthesis_count`, `meta_structure_hash`
- `meta_architect_tokens`, `meta_builder_tokens`, `meta_critic_tokens`
- `generated_at_unix`, `has_error`, `meta_error_step`

Renders as Markdown with the `_content` synthesis body.

## Archive snapshots

Since service 0.21.0 no rule matches `**/.meta/archive/*.json`: the `meta-archive` rule earlier versions registered is gone, and leaves a running watcher as soon as the service registers its rule set, which replaces the old one. `meta_detail` with `includeArchive` reads archive snapshots from disk, so archive search through the watcher is no longer supported, and the `metaArchiveProperty` config key is deprecated and ignored.

The watcher still indexes every file under its watch paths, so add `**/.meta/archive/**` to its `watch.ignored` and prune the existing points. The service's `migrating-to-0.21.md` guide gives the procedure.

## Re-registration

Rules are registered at startup with 10-retry exponential backoff. A periodic health check (configurable via `watcherHealthIntervalMs`, default 60s) monitors watcher uptime independently of the synthesis scheduler. If the watcher restarts (uptime decreases), rules are automatically re-registered. The `/status` endpoint reports `rulesRegistered` in the watcher dependency block.

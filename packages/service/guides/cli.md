---
title: CLI Reference
---

# CLI Reference

All commands support `-p, --port <port>` to specify the service port (default: 1938).

The commands that call the service (`list`, `detail`, `preview`, `synthesize`, `seed`, `unlock`, `abort`, `queue list`, `queue clear`) find it the way every Jeeves component does: the meta URL in the platform core config (`<configRoot>/jeeves-core/config.json`, `services.meta.url`), else `http://127.0.0.1:1938`; a non-default `--port` replaces the port. They take `-w, --workspace <path>` and `--config-root <path>`; when a flag is absent, `JEEVES_WORKSPACE` / `JEEVES_CONFIG_ROOT`, then `core.workspace` / `core.configRoot` in the workspace's `jeeves.config.json`, then `.` / `./config` apply.

## `jeeves-meta start`

Start the HTTP service.

```bash
jeeves-meta start --config /path/to/config.json
# or: jeeves-meta start -c /path/to/config.json
# or: set JEEVES_META_CONFIG env var and omit --config
```

The config path is resolved from `--config` / `-c` flag first, then falls back to the `JEEVES_META_CONFIG` environment variable.

### Config Loading

- **`@file:` indirection** — string config values starting with `@file:` are replaced with the contents of the referenced file, resolved relative to the config file's directory. Used for `defaultArchitect` and `defaultCritic` prompts.
- **`${VAR}` substitution** — all string values undergo environment variable substitution. Unset variables cause a startup error.

## `jeeves-meta status`

Show service health, queue state, dependency status, and meta summary.

## `jeeves-meta list`

List all discovered meta entities with summary statistics.

## `jeeves-meta detail <path>`

Show full detail for a single meta entity, including scope info and staleness score.

## `jeeves-meta preview [--path <path>]`

Forecast: preview the next synthesis and its inputs without running any LLM calls or saving anything. It applies changes the scheduler has not detected yet, so it can differ from `list` and `queue` by exactly those. Shows scope files, delta files, architect trigger reasons, and token estimates.

## `jeeves-meta synthesize [--path <path>]`

Enqueue a synthesis. If `--path` is provided, that specific meta is enqueued with priority; a path with no `.meta/meta.json` fails with `META_NOT_FOUND` (404), a meta rejected for repeated empty briefs is lifted and owes the architect, and a meta whose sequence is already running answers `alreadyQueued`. Otherwise, the meta the scheduler would pick next is selected and enqueued. The queued meta runs a full cycle: every phase it owes, back to back, until it is fully fresh or a phase fails. `owedPhase` names the first.

## `jeeves-meta seed <path>`

Create a `.meta/` directory with a fresh `meta.json` (containing a new UUID `_id`).

## `jeeves-meta unlock <path>`

Remove a `.lock` file from a meta entity. Use when a lock is stale due to a crashed synthesis.

## `jeeves-meta abort`

Abort the running sequence. A running phase is recorded failed (`_error.code` `ABORT`) and retried on a later tick; between phases, nothing is marked failed and the answer names the phase that would have run next. The service releases the sequence's `.lock` itself.

## `jeeves-meta prune`

Prune old archive snapshots beyond `maxArchive` for all metas. Not available yet: the service has no prune route ([#69](https://github.com/karmaniverous/jeeves-meta/issues/69)), so the command says so and exits 1. Archives are still pruned after every full synthesis cycle.

## `jeeves-meta queue list`

Show the current queue state (three-layer model: current, pending, automatic).

## `jeeves-meta queue clear`

Remove all pending items from the queue, triggered or scheduled.

## `jeeves-meta config [-c <config-path>]`

Query the active service config (or validate a candidate config file locally). Supports JSONPath via `-c` for local files or queries the running service's `GET /config` endpoint.

## `jeeves-meta service install|start|stop|status|remove`

Print OS-specific instructions for managing the service as a system daemon (NSSM on Windows, launchd on macOS, systemd on Linux).

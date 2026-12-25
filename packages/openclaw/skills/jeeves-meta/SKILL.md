---
name: jeeves-meta
description: >
  jeeves-meta knowledge synthesis: status, list or inspect .meta/ entities, trigger or seed synthesis, queue, service, stale, failed or locked metas.
---

# jeeves-meta — OpenClaw Skill

## Overview

jeeves-meta is the Jeeves platform's knowledge synthesis engine. It discovers `.meta/` directories via the watcher's filesystem walk endpoint (`POST /walk`), gathers context from co-located source files, and uses a three-step LLM process (architect, builder, critic) to produce structured synthesis artifacts.

Each meta entity carries a **phase-state machine** (`_phaseState`) tracking the state of each phase independently: `fresh`, `stale`, `pending`, `running`, or `failed`. The scheduler picks **one meta per tick** across the entire corpus (by the phase it owes: critic > builder > architect priority) and runs every phase it owes back to back, a full cycle. A sequence stops at its first failure, and only the failed phase is retried on a later tick, so a failure never re-runs the full pipeline.

**Requires:** jeeves-watcher ≥ 0.10.0 (provides `POST /walk` and auto rules-reindex on registration).

Discovery is filesystem-based (no Qdrant dependency). The service registers virtual inference rules with the watcher for rendering and metadata tagging; the watcher's `/status` response includes `rulesRegistered` to surface registration health.

**Plugin isolation.** The plugin talks only to the meta service's HTTP API (and to the OpenClaw gateway that hosts it). The service owns the watcher client: the plugin never calls the watcher, and a plugin change should not add a direct watcher call. To read or change what the watcher holds, go through the service, or use the watcher's own tools.

## Available Tools

### meta_list

List all `.meta/` directories with summary stats and per-meta projection. Supports filtering by path prefix, error status, exact error code, staleness, lock state, and disabled status. Use for engine health checks and finding stale knowledge. Each meta entry includes `phaseState` (`{ architect, builder, critic }`) showing the per-phase state, and `errorCode`, the code of the meta's last error (`null` when it has none).

**Parameters:**

- `pathPrefix` (optional): Only metas in this directory or below it. Give the full path, as `meta_list` returns paths (e.g. `j:/domains/github`): case matters, the drive letter's too, folder names are matched whole, so `j:/domains/git` leaves out `j:/domains/github`, and part of a path (`github/`) matches nothing
- `filter` (optional): Structured filter (`{ hasError: true }`, `{ staleHours: 24 }`, `{ disabled: true }`, `{ errorCode: "EMPTY_BRIEF_REJECTED" }`). `errorCode` matches `_error.code` exactly: `EMPTY_BRIEF_REJECTED` lists the metas rejected after repeated empty architect briefs, `EMPTY_BRIEF` those still retrying
- `fields` (optional): Property projection array

### meta_detail

Full detail for a single meta, with optional archive history. Includes `phaseState` showing the per-phase state machine status. Archive entries are the snapshots in `.meta/archive/`, read from disk and projected like the meta (the same fields, and `fields` applies to them too); each carries its `_archivedAt`.

**Parameters:**

- `path` (required): `.meta/` or owner directory path
- `fields` (optional): Property projection
- `includeArchive` (optional): false, true, or number (N most recent)

### meta_preview

Forecast for the next synthesis candidate: it runs change detection and the owed-phase rule without saving anything, so it can differ from `meta_list` and `meta_queue` only by changes the scheduler has not detected yet. Shows scope files, delta files, architect trigger reasons, steer status, structure changes, and the phase that would execute next — without running any LLM calls. Includes `phaseState`, `owedPhase` (the phase that would run), `inputStatus` (informational flags: structureHash, steerChanged, architectChanged, criticChanged, crossRefsDeclChanged, crossRefContentChanged, scopeEdited, childContentChanged; the last two report an own scope file edited, or a child's content changed, since the last build), and `architectInvalidators` (list of reasons architect was triggered, e.g. `structureHash`, `steer`, `_crossRefs`, `firstRun`, `architectEvery`, `rejectionLifted` when a change lifted a rejected meta, `failedRetry` when a failed architect is retried, or `pending` when an earlier change or a manual trigger left the architect pending). Use before `meta_trigger` to understand what will happen.

**Parameters:**

- `path` (optional): Specific `.meta/` or owner directory path. If omitted, previews the meta the scheduler would pick next.

### meta_trigger

Enqueue a synthesis for a specific meta or the meta the scheduler would pick next. The synthesis runs asynchronously in the service queue; the tool returns immediately with the queue position. The meta runs a full cycle: every phase it owes, back to back, until it is fully fresh, a phase fails or the builder declines. Includes `owedPhase` in the response showing the first phase that will execute. A meta whose sequence is already running answers `alreadyQueued: true`. A path with no `.meta/meta.json` fails with `META_NOT_FOUND` (404) and queues nothing. A meta rejected for repeated empty architect briefs is lifted by a trigger: its error is cleared and it is queued with `owedPhase: architect`.

**Parameters:**

- `path` (optional): Specific `.meta/` or owner directory path. If omitted, synthesizes the meta the scheduler would pick next.

### meta_seed

Create a new `.meta/` directory with a skeleton `meta.json` (containing a UUID `_id`). Use this to bootstrap synthesis for a new path before the first cycle runs. Supports optional cross-references for metas that aggregate context from other metas.

**Parameters:**

- `path` (required): Owner directory path where `.meta/` will be created.
- `crossRefs` (optional): JSON array of cross-ref owner paths (e.g. `'["j:/path/a","j:/path/b"]'`). Written as `_crossRefs` in the initial `meta.json`.
- `steer` (optional): Steering prompt string. Written as `_steer` in the initial `meta.json`.

### meta_unlock

Remove a stale `.lock` file from a meta entity. Locks are created during synthesis and normally cleaned up automatically; use this when a synthesis crashed and left a lock behind.

**Parameters:**

- `path` (required): `.meta/` or owner directory path with a stuck lock.

### meta_config

Query the running service configuration. Supports optional JSONPath filtering to extract specific settings. Sensitive fields (`gatewayApiKey`, `serverKey`) are redacted.

**Parameters:**

- `path` (optional): JSONPath expression (e.g. `$.schedule`). If omitted, returns the full sanitized config.

### meta_update

Update user-settable reserved properties on a meta entity. Use this to toggle `_disabled`, change `_steer`, adjust `_emphasis` or `_depth`, or modify `_crossRefs` — without editing `meta.json` directly on the filesystem.

**Parameters:**

- `path` (required): `.meta/` or owner directory path.
- `updates` (required): Object with properties to set. Supported: `_steer`, `_emphasis`, `_depth`, `_crossRefs`, `_disabled`. Set a value to `null` to remove the property.

### meta_queue

Queue management: list pending items, clear the queue, or abort current synthesis. The queue has three layers: `current` (the running sequence's phase: the one running, or between phases the one owed next), `pending` (entries waiting to run, explicitly triggered or scheduled), and `automatic` (scheduler-computed candidates).

**Parameters:**

- `action` (required): One of `list`, `clear`, `abort`.
  - `list`: Show current queue state (current with phase, pending entries, automatic candidates).
  - `clear`: Remove all pending queue entries, triggered or scheduled.
  - `abort`: Stop the running sequence. A phase that is running is recorded failed with `_error.code` `ABORT` and retried on a later tick; between phases, nothing is marked failed and the answer names the phase that would have run next. The sequence's `.lock` is left to the service.

## When to Use

- **Checking synthesis health:** `meta_list`
- **Finding stale knowledge:** `meta_list` with `filter: { staleHours: 24 }`
- **Checking errors:** `meta_list` with `filter: { hasError: true }`
- **Finding rejected metas:** `meta_list` with `filter: { errorCode: "EMPTY_BRIEF_REJECTED" }`; `meta_trigger` lifts a rejection
- **Getting full details:** `meta_detail` with optional `includeArchive: 5`
- **Understanding what a cycle will do:** `meta_preview`
- **Forcing a refresh:** `meta_trigger` with optional path
- **Seeding a new meta:** `meta_seed` with path (and optional `crossRefs`)
- **Seeding a cross-ref meta:** `meta_seed` with path and `crossRefs` JSON array
- **Checking cross-ref health:** `meta_detail` with path — `crossRefs` array shows resolved/missing status
- **Clearing a stuck lock:** `meta_unlock` with path
- **Inspecting service config:** `meta_config` with optional JSONPath
- **Checking queue state:** `meta_queue` with action `list`
- **Clearing queued work:** `meta_queue` with action `clear`
- **Aborting stuck synthesis:** `meta_queue` with action `abort`
- **Disabling a meta:** `meta_update` with path and `updates: { _disabled: true }`
- **Re-enabling a meta:** `meta_update` with path and `updates: { _disabled: null }`
- **Changing steer via API:** `meta_update` with path and `updates: { _steer: "new focus" }`
- **Reading synthesis output:** Use `watcher_search` filtered by the properties configured in `metaProperty` (e.g. `{ "domains": ["meta"] }` in production). Archive snapshots carry no meta properties (the service no longer registers the `meta-archive` rule); read them with `meta_detail` and `includeArchive`, and keep them out of the watcher index (see Troubleshooting).

## Key Concepts

- **Steering (`_steer`):** Human-written prompt in `meta.json` that guides synthesis focus. The only field humans typically write.
- **Cross-references (`_crossRefs`):** Optional array of owner paths pointing to other metas. Referenced metas' `_content` is included as context for the architect and builder steps (not the critic). Enables organizational views that aggregate across source domains without requiring data co-location. Cycles are permitted (A refs B, B refs A). No transitive closure — if A needs C's content, declare the ref explicitly.
- **Staleness:** Time since the last synthesis, or since the last check that found nothing to do. Deeper metas (leaves) update more often than rollup metas (parents). A change to a child's or cross-referenced meta's `_content`, or an edit to one of the meta's own files, re-runs its builder when change detection next scans it; each meta still synthesizes on its own turn, one per tick.
- **Disabled (`_disabled`):** Set `_disabled: true` on a meta to exclude it from automatic staleness scheduling. The scheduler and auto-select both skip disabled metas. Manual triggers (`meta_trigger` with explicit path) still work. Use `meta_update` to toggle the flag.
- **Three steps:** Architect crafts the task brief, Builder produces content, Critic evaluates quality. The feedback loop self-improves over cycles.
- **Archives:** Each cycle creates a timestamped snapshot in `.meta/archive/`. `meta_detail` reads them from disk; the watcher should not index them.
- **Progressive synthesis (`_state`):** The builder can set an opaque `_state` value in its output JSON. This state is persisted in `meta.json` and passed back as context on the next cycle, enabling multi-cycle progressive work (e.g. phased analysis, incremental refinement). On builder timeout, the engine attempts to recover partial output — if `_state` advanced, it saves the new state without overwriting existing content.
- **Phase-state machine (`_phaseState`):** Each meta tracks its three phases independently: `{ architect: <state>, builder: <state>, critic: <state> }`. States are `fresh`, `stale`, `pending`, `running`, or `failed`. The scheduler picks the single highest-priority owed phase across all metas each tick (critic > builder > architect, with staleness tiebreaking). Failed phases are automatically retried on the next tick (promoted from `failed` → `pending`). Only the failed phase reruns — upstream/downstream phases are untouched (surgical retries). A full cycle completes only when all three phases are `fresh`, at which point the archive snapshot is taken and `_synthesisCount` increments. The builder may instead decline when its brief is unchanged since its last build and nothing significant changed: `_content` is kept, builder and critic become `fresh`, `_synthesisCount` increments and no snapshot is taken. Legacy metas without `_phaseState` have their state derived automatically from existing fields on first load. `_phaseState` is the field stored in `meta.json`. The API and the tools (`meta_list`, `meta_detail`, `meta_preview`) report the effective state as a top-level `phaseState`, derived from the stored value (or, for a legacy meta, from its other fields): read that one. `meta_detail` also returns the raw stored value as `meta._phaseState`, which a legacy meta lacks.

## Configuration

### Config File

Location determined by `JEEVES_META_CONFIG` env var or `--config` CLI flag. Canonical deployment: `J:\config\jeeves-meta\config.json`.

Key settings:

| Setting | Default | Description |
| --- | --- | --- |
| `watcherUrl` | (required) | Watcher service URL (e.g. `http://localhost:1936`) |
| `gatewayUrl` | `http://127.0.0.1:18789` | OpenClaw gateway URL for subprocess spawning |
| `gatewayApiKey` | (optional) | API key for gateway authentication |
| `metaProperty` | (required) | Watcher metadata properties applied to live `.meta/meta.json` files. `Record<string, unknown>` — any shape accepted. Avoid underscore-prefixed keys (e.g. `_meta`) — they may conflict with watcher reserved fields and break rendering. |
| `metaArchiveProperty` | (deprecated) | Ignored since service 0.21.0, which no longer registers the `meta-archive` rule; a config that still sets it loads with one warning, and 4.0.0 removes the key. Remove it. |
| `architectEvery` | 10 | Re-run architect every N cycles even if structure unchanged |
| `depthWeight` | 0.5 | Exponent for depth-based scheduling (0 = pure staleness) |
| `maxArchive` | 20 | Max archived snapshots per meta |
| `maxLines` | 500 | Max lines for builder context |
| `skipUnchanged` | true | `true`: a meta rebuilds only when its inputs change. `false`: every built meta's builder re-runs each time Tier 2 scans it, even with no change, so backoff never engages |
| `thinking` | `low` | Thinking level for spawned LLM sessions |
| `port` | 1938 | HTTP API listen port |
| `schedule` | `0 * * * *` | Cron expression for automatic synthesis scheduling (hourly since service 0.21.0; it was `*/30 * * * *`) |
| `serverUrl` | `http://127.0.0.1:1934` | jeeves-server base URL for progress report links |
| `serverKey` | (optional) | jeeves-server machine key seed for progress-report links (required from jeeves-server 3.15.0). The service sends the derived key as `k`; on 401/403 it logs one warning and reports without links. Redacted in `meta_config`. |
| `templates` | (see docs) | Templates for phase start, end, and error progress reports |
| `reportChannel` | (optional) | Gateway channel name (e.g. `slack`). Legacy: also used as target if `reportTarget` is unset. |
| `reportTarget` | (optional) | Channel/user ID to send progress messages to. Disable synthesis of this channel's archive (see Progress Reporting) |
| `watcherHealthIntervalMs` | 60000 | Interval of the watcher health check that re-registers virtual rules after a watcher restart (0 disables it) |
| `tier2ScanLimit` | 50 | Max all-fresh candidates to scan per tick in Tier 2 invalidation |
| `workspaceDir` | OS tmpdir + `/jeeves-meta` | Directory for sub-agent output staging files |
| `stagingRetries` | 10 | Max retries when staging file not yet visible after session completion (min 0) |
| `stagingRetryDelayMs` | 250 | Delay between staging file retry attempts in ms (min 0) |
| `defaultSteer` | (optional) | Steering prompt for every meta without its own `_steer`. Hot-reloadable; changing it re-runs the architect of each meta it applies to, one meta per tick |
| `emptyBriefRetries` | 3 | Consecutive empty architect briefs after which a meta is rejected (min 1). Hot-reloadable; read when an empty brief is recorded |
| `previewDeltaFilesCap` | 50 | Max delta files included in `/preview` response; excess sets `deltaFilesTruncated: true` (min 1) |
| `logging.level` | `info` | Log level (trace/debug/info/warn/error) |
| `logging.file` | (optional) | Log file path |

### Meta Discovery

Discovery is entirely filesystem-based (no Qdrant dependency). The engine:

1. **Registers a virtual inference rule** at service startup. The rule matches `**/.meta/meta.json` and applies the configured `metaProperty` values as watcher metadata on those indexed points. Archive snapshots get no rule: `meta_detail` reads them from disk. Registration retries with exponential backoff (10 attempts). A periodic health check (`watcherHealthIntervalMs`, default 60 s) notices a watcher restart (its uptime goes down) and registers the rules again, so a watcher restart needs no meta service restart.

2. **Discovers metas** via `watcher.walk(["**/.meta/meta.json"])` — a filesystem walk provided by the watcher's `POST /walk` endpoint. This enumerates all `.meta/meta.json` files under watched paths without using Qdrant or any vector database queries.

3. **Deduplicates** results by `.meta/` directory path and builds the ownership tree.

**Important:** If you change `metaProperty` in config, you must:

- Restart the jeeves-meta service (so it re-registers virtual rules with the new property values)
- Trigger a watcher rules reindex (`watcher_reindex` with scope `rules`) so existing indexed points get retagged with the new properties

### Configuring Meta Properties

`metaProperty` is a `Record<string, unknown>` — any JSON-serializable key-value structure. The virtual rule spreads these properties onto every matching indexed point. The discovery filter is derived from the same properties.

**Example configurations:**

```json
// Tagging live metas:
{
  "metaProperty": { "_meta": "current" }
}

// Using watcher domains:
{
  "metaProperty": { "domains": ["meta"] }
}

// Custom tagging:
{
  "metaProperty": { "project": "myproject", "kind": "synthesis" }
}
```

### Prompt System

The service ships with built-in default architect and critic prompts. Prompts ship with the package and cannot be overridden via config.

**Per-meta overrides:** Set `_architect` or `_critic` directly in a `meta.json` to override the defaults for that specific entity.

**Template variables:** All prompts (built-in and per-meta) are compiled as Handlebars templates at synthesis time with access to:

- `{{config.maxLines}}`, `{{config.architectEvery}}`, etc.
- `{{scope.fileCount}}`, `{{scope.deltaCount}}`, `{{scope.childCount}}`, `{{scope.crossRefCount}}`
- `{{meta._depth}}`, `{{meta._emphasis}}`

The architect prompt can write template expressions into its `_builder` output using escaped syntax (`\{{config.maxLines}}`). These pass through the architect compilation as literal `{{...}}` text and resolve when the builder prompt is compiled.

### Minimal Config Example

A minimum viable config file requires `watcherUrl` and `metaProperty`:

```json
{
  "watcherUrl": "http://localhost:1936",
  "gatewayUrl": "http://127.0.0.1:18789",
  "gatewayApiKey": "your-api-key",
  "metaProperty": { "_meta": "current" }
}
```

All other fields use sensible defaults (port 1938, hourly schedule, depth weight 0.5, built-in prompts, etc). Add `reportChannel`, `logging`, etc. as needed.

### Adding New Metas

1. Create the `.meta/` directory under the domain path
2. Seed it: `jeeves-meta seed <path>` — creates `meta.json` with a UUID (`_id`). All other fields are populated on first synthesis
3. Optionally edit `meta.json` to set `_steer`, `_depth`, `_emphasis`, and `_crossRefs`
4. Wait for the watcher to index the new `meta.json` (typically seconds via chokidar file watching)
5. The entity appears in `meta_list` on the next query

**Note:** `_id` is optional in `meta.json`. A minimal stub of just `{}` or `{ "_steer": "..." }` is valid — a UUID will be auto-generated on first synthesis. The `meta_seed` tool and auto-seed always generate `_id` at creation time.

### Auto-Seed Policy

The `autoSeed` config field enables declarative, config-driven `.meta/` creation. It is an array of policy rules, each with the shape:

```json
{
  "match": "<glob>",
  "steer": "<optional>",
  "crossRefs": ["<optional>"],
  "parentDepth": 0
}
```

- **`match`** (required) — a glob pattern compatible with `watcher.walk()`. The watcher walks all watched paths matching this glob and returns file paths. Parent directories of matched files become seed candidates.
- **`steer`** (optional) — steering prompt written as `_steer` in the seeded `meta.json`.
- **`crossRefs`** (optional) — array of cross-ref owner paths written as `_crossRefs` in the seeded `meta.json`.
- **`parentDepth`** (optional, default 0) — walk up this many extra parent levels from the matched file's directory. **Evaluation order: Rules are processed in array order. If multiple rules match the same directory, the last match wins for `steer` and `crossRefs`.

**Behavior:**

- Auto-seed runs at the start of each scheduler tick, before candidate discovery. Directories that already have a `.meta/` subdirectory are skipped.
- Empty directories (no files matching any glob) will not be seeded — the watcher walk only returns actual file paths, and parent directories are derived from those.
- The `autoSeed` field hot-reloads with all other non-restart-required config fields.

**Example:**

```json
{
  "autoSeed": [
    { "match": "domains/meetings/*/**", "steer": "Summarize this meeting." },
    { "match": "domains/github/**/*.md", "steer": "Summarize this repository." }
  ]
}
```

### Adding Cross-Reference Metas

For metas that aggregate context from other metas (e.g. an organizational rollup that pulls from GitHub, Slack, and email metas):

1. Seed with cross-refs: use `meta_seed` with both `path` and `crossRefs` parameters. Example: seed `j:/veterancrowd/projects/ops` with refs to `["j:/veterancrowd/github","j:/veterancrowd/slack"]`
2. Set `_steer` to guide synthesis focus across the referenced sources
3. Verify refs: `meta_detail <path>` shows `crossRefs` status (resolved/missing)
4. Cross-ref metas can have zero sibling files — all context comes from refs and child metas. The engine handles empty scopes gracefully.

**Pure meta trees:** Directories containing only `.meta/` subdirectories and no source data are valid. Use `_crossRefs` and `_steer` to define what context flows in. Useful for organizational views (people, projects) that aggregate across physically distributed data.

### Tuning Scheduling

- **`_depth`:** Higher = updates more often. Defaults from tree nesting depth.
- **`_emphasis`:** Per-meta multiplier (default 1). Set 2 to double priority, 0.5 to halve it.
- **`depthWeight`:** Global exponent. Set 0 for pure staleness rotation.
- **`architectEvery`:** Higher = fewer architect runs (cheaper but slower to adapt to structural changes).

### Config Hot-Reload

All config fields hot-reload without restarting the service **except** these restart-required fields:

- `port` — HTTP listen port
- `watcherUrl` — watcher service URL
- `gatewayUrl` — OpenClaw gateway URL
- `gatewayApiKey` — gateway authentication key

Edit the config file and save; the service detects changes via `fs.watchFile`. When a restart-required field changes, the service logs a warning but the change does not take effect until restart. All other fields (including `schedule`, `reportChannel`, `metaProperty`, timeouts, `autoSeed`, `logging.level`, etc.) are applied immediately.

### Progress Reporting

When `reportTarget` (or, legacy, `reportChannel` alone) is set, the service sends real-time progress messages to that channel via the OpenClaw gateway. Events include: synthesis started, phase started/completed (architect, builder, critic), synthesis completed, and errors. This uses `/tools/invoke` → `message` tool — zero LLM token cost.

**Synthesis must be disabled for the report channel's archive.** If the channel's message archive is indexed and a meta covers it (its own `.meta/`, for example one created by an `autoSeed` rule over channel archives, or a parent meta over all channels), the service synthesizes its own progress log: on one production instance that meta covered ~28,900 messages, ~28,750 of them the bot's own notices, at roughly 50K tokens per phase. Use a **dedicated report channel**, so excluding its archive drops no human discussion.

After setting `reportTarget`:

1. Find the metas in the channel's archive: `meta_list` with `pathPrefix` set to the full path of the channel's archive directory (usually the directory whose name contains the channel ID). This lists the channel's own meta and any below it.
2. Disable every meta it returns: `meta_update` with each path and `updates: { _disabled: true }`. `_disabled` applies to one meta, not to the metas below it. The scheduler then skips them; an explicit `meta_trigger` would still run one.
3. If the channel directory itself has no meta, create one and disable it at once: `meta_seed` with the channel's archive directory, then step 2. A directory with its own meta, even a disabled one, is left out of every parent meta's scope; without one, a parent meta (for example one over all channels) still synthesizes the channel's messages.
4. Make sure no `autoSeed` rule's `match` seeds directories inside the channel's archive (narrow the glob if one does). Auto-seed skips a directory that already has a `.meta/`, but a rule that matches subdirectories (per-month folders, say) keeps seeding new metas there, and they start enabled.

### Bootstrapping Signals

The plugin writes nothing into workspace files or the system prompt. Check live state with the tools:

- **Service unreachable:** any `meta_*` tool returns a connection error with troubleshooting guidance; see this skill's Bootstrapping section
- **No entities found:** `meta_list` returns an empty list; see this skill's Bootstrapping section

## Bootstrapping

### Prerequisites

Before the synthesis engine can operate:

1. **OpenClaw gateway** must be running (the service spawns LLM sessions through it via `gatewayUrl`)
   - Verify: `openclaw gateway status` or check the URL in config

2. **jeeves-watcher** must be running and indexing data
   - Verify: `watcher_status` tool or `curl http://localhost:1936/status`
   - The watcher provides both semantic search and structured scan

3. **Qdrant** must be running
   - Verify: `curl http://localhost:6333/healthz`

4. **Config file** must exist at the path specified by `JEEVES_META_CONFIG`
   - Must contain valid `watcherUrl` and `metaProperty` (a leftover `metaArchiveProperty` is ignored, with a warning)
   - Built-in architect and critic prompts ship with the package; no prompt configuration is required

5. **`.meta/` directories** must exist and be within paths the watcher indexes
   - Seed new metas: `jeeves-meta seed <path>`

### Installation

1. Install and start the jeeves-meta service:

```bash
npm install -g @karmaniverous/jeeves-meta
jeeves-meta start --config J:\config\jeeves-meta\config.json
```

2. Install the OpenClaw plugin with the Jeeves CLI, which also writes the plugin config (`configRoot`, `apiUrl`):

```bash
jeeves install meta --config-root J:\config
```

Or install it directly with OpenClaw and configure it yourself:

```bash
openclaw plugins install npm:@karmaniverous/jeeves-meta-openclaw@<version> --pin --accept-capabilities
```

To uninstall: `jeeves uninstall` or `openclaw plugins uninstall jeeves-meta-openclaw`.

3. Configure the plugin. `configRoot` (the platform config root) is needed by `meta_service` `install`; set it in plugin config or via the `JEEVES_CONFIG_ROOT` env var. The plugin loads without it and logs one warning. `apiUrl` is only needed if the service runs on a non-default port or host:

```json
{
  "plugins": {
    "entries": {
      "jeeves-meta-openclaw": {
        "enabled": true,
        "config": {
          "apiUrl": "http://127.0.0.1:1938",
          "configRoot": "J:/config"
        }
      }
    }
  }
}
```

4. Restart the OpenClaw gateway to load the plugin.

5. Verify: `meta_status` reports the service healthy and `jeeves-meta` appears in available skills.

### First Synthesis

1. Check discovery: `meta_list` — should show your `.meta/` entities. If progress reporting is configured, disable the report channel's archive meta first (see Progress Reporting)
2. Preview: `meta_preview` — verify scope files and delta detection
3. Trigger: `meta_trigger` — run the first cycle
4. Review: `meta_detail <path>` with `includeArchive: 1` — check output quality
5. Iterate on `_steer` prompts if needed

### System Service Management

For production deployments, install as a system service:

```bash
jeeves-meta service install --config J:\config\jeeves-meta\config.json
```

This prints OS-specific instructions:

- **Windows:** NSSM service commands
- **macOS:** launchd plist
- **Linux:** systemd unit

Management commands (print OS-specific equivalents):

```bash
jeeves-meta service start     # print start instructions
jeeves-meta service stop      # print stop instructions
jeeves-meta service status    # query running service via HTTP API
jeeves-meta service remove    # print removal instructions
```

### HTTP API

The service exposes these endpoints (default port 1938):

| Method | Path | Description |
| --- | --- | --- |
| GET | `/status` | Service health, queue state, dependency checks, phase-state summary |
| GET | `/metas` | List metas with filtering and field projection |
| GET | `/metas/:path` | Single meta detail with optional archive |
| PATCH | `/metas/:path` | Update user-settable reserved properties |
| GET | `/preview` | Forecast for the next synthesis candidate (saves nothing) |
| POST | `/synthesize` | Enqueue synthesis (a specific path, or the scheduler's next pick) |
| POST | `/synthesize/abort` | Abort the currently running synthesis |
| POST | `/seed` | Create `.meta/` directory + meta.json |
| POST | `/unlock` | Remove `.lock` file from a meta entity |
| GET | `/config` | Query sanitized config with optional JSONPath (`?path=$.schedule`) |
| POST | `/config/apply` | Apply a config patch (merge or replace) |
| GET | `/queue` | Queue state: `current` (with phase), `pending` entries, `automatic` candidates |
| POST | `/queue/clear` | Remove all pending queue entries, triggered or scheduled |
| GET | `/openapi.json` | OpenAPI 3.1 document of every route |

All endpoints return JSON and validate their requests (a malformed request is `HTTP 400` `FST_ERR_VALIDATION`). The OpenClaw plugin tools call these endpoints through `@karmaniverous/jeeves-meta-sdk`.

### Error codes

A failed tool reads `Error: HTTP <status>: <body>`; the body is `{ statusCode, code, error, message }`. Act on the `code`:

| `code` | Status | What it means | What to do |
| --- | --- | --- | --- |
| `META_NOT_FOUND` | 404 | No meta at that path | Check the path with `meta_list` (owner path or `.meta/` path); create it with `meta_seed` |
| `META_ALREADY_EXISTS` | 409 | `meta_seed` on a path that already has `.meta/` | Nothing to create; use `meta_update` to change it |
| `META_NOT_LOCKED` | 409 | `meta_unlock` on a meta with no lock | Nothing to do; it is already unlocked |
| `META_WATCHER_UNAVAILABLE` | 503 | The service could not reach jeeves-watcher | Check `watcher_status`; retry once the watcher is up (see Troubleshooting) |
| `META_NOT_READY` | 503 | The service is starting | Retry in a few seconds; `meta_status` (it reports `serviceState: "starting"`) and `meta_config` work meanwhile |
| `META_INVALID_JSONPATH` | 400 | `meta_config` with a JSONPath that cannot be evaluated | Fix the expression (e.g. `$.schedule`) |
| `META_CONFIG_UNAVAILABLE` | 500 | `meta_config_apply` on a service started without a config file | Restart the service with `--config <path>`, or edit the config file directly |
| `JEEVES_CONFIG_INVALID` | 400 | `meta_config_apply`: the patched config is invalid | Read `message` for the failing field; fix the patch |
| `JEEVES_CONFIG_REDACTED_WRITE` | 400 | `meta_config_apply`: the patch writes `[REDACTED]`, copied from `meta_config`, over a secret | Leave that field out of the patch, or give its real value. With `replace: true`, give the real value: leaving it out deletes the key |
| `FST_ERR_VALIDATION` | 400 | A tool sent a request its route rejects | Read `message`; check the tool's parameters |
| (no code) | 500 | An unexpected failure | Read the service log (`jeeves-meta service status`); report it |

No error carries `Retry-After`. A connection error (no HTTP status) means the service is unreachable: see Troubleshooting.

## Service CLI

The service package ships a CLI:

```bash
jeeves-meta <command> [options]
```

Commands: `start`, `status`, `list`, `detail`, `preview`, `synthesize`, `seed`, `unlock`, `abort`, `prune` (no API route yet, #69), `config`, `queue list|clear`, `service install|start|stop|status|remove`.

Config resolution: `--config` flag → `JEEVES_META_CONFIG` env var → error. All client commands support `-p, --port` to specify the service port (default: 1938). The `start` command uses `--config`/`-c` instead (port is read from the config file).

## Operational Monitoring

Recommended periodic checks:

- **Errors:** `meta_list` with `filter: { hasError: true }` — investigate and retry with `meta_trigger`
- **Failed phases:** `/status` (`meta_status`) reports failed phases in `phaseStateSummary`. Failed phases auto-retry on the next scheduler tick. Use `meta_detail` on a failing meta to inspect its `phaseState` and `meta._error`.
- **Stuck locks:** `meta_list` with `filter: { locked: true }` — locks older than 30 minutes indicate a crashed synthesis; use `jeeves-meta unlock`
- **Stale knowledge:** `meta_list` with `filter: { staleHours: 48 }` — check if the scheduler is running and the watcher is up
- **Phase health:** `/status` includes `phaseStateSummary` with aggregate counts per phase (`fresh`, `stale`, `pending`, `running`, `failed`) and `nextPhase` showing the next candidate.
- **Meta counts:** `/status` includes `health.metaCounts` with totals: `total`, `enabled`, `disabled`, `neverSynthesized`, `stale`, `errors`, and `locked`.
- **Service health:** `/status` endpoint (via `meta_list` summary or direct HTTP) includes dependency status for watcher and gateway

The plugin no longer injects these stats into the system prompt; call `meta_status` and `meta_list` when you need them.

## Troubleshooting

### Service unreachable

**Symptom:** `meta_*` tools return a connection error for the meta service **Cause:** Meta service not running or wrong `apiUrl` in plugin config **Fix:**

1. Check if the service is running: `jeeves-meta service status` or `curl http://localhost:1938/status`
2. If down, start it: `jeeves-meta service start` or `jeeves-meta start --config <path>`
3. If running on a different port, update `apiUrl` in plugin config

### configRoot not configured

**Symptom:** `meta_service` `install` returns "configRoot not configured", or the gateway log shows "[jeeves-meta] configRoot not configured yet" **Cause:** The plugin was loaded before its config was written (normal right after `openclaw plugins install`), or no config root is set **Fix:** Set `plugins.entries.jeeves-meta-openclaw.config.configRoot` (e.g. via `jeeves install --config-root <path>`) or the `JEEVES_CONFIG_ROOT` env var. The other `meta_service` actions and all other `meta_*` tools do not read `configRoot` and keep working.

### Watcher unreachable

**Symptom:** `meta_status` reports the watcher dependency as unreachable **Cause:** Watcher service not running or wrong URL in meta service config **Fix:**

1. Check watcher status: `watcher_status` tool or `curl http://localhost:1936/status`
2. If down, start the watcher service
3. If running on a different port, update `watcherUrl` in meta service config and restart the service

### No entities discovered

**Symptom:** `meta_list` returns empty **Cause:** No `.meta/meta.json` files indexed, or `metaProperty` mismatch **Fix:**

1. Verify `.meta/meta.json` files exist on disk
2. Check that the watcher indexes those paths (paths must be in watcher's configured `watch` globs)
3. Check that `metaProperty` in config matches the properties actually set on indexed points. If you changed `metaProperty`, run `watcher_reindex` with scope `rules` and restart the meta service.
4. Seed new metas if needed: `jeeves-meta seed <path>`

### Synthesis stuck (locked entities)

**How locking works.** Two things keep a meta from being synthesized twice at once. While a sequence runs on a meta, the service holds it in an in-memory sequence guard: a second trigger answers `alreadyQueued`, and change detection skips it. The guard lives only in the service process and ends with the sequence or the process. Separately, each phase writes `.meta/.lock` while it runs: first the service's process id and start time (the lock is then _active_), then the phase's result, staged there before it is copied to `meta.json` (the lock is then _staged_, not active). The service removes the lock when the phase ends, and removes every lock left behind at start-up. An active lock older than 30 minutes is stale and no longer counts. `locked: true` in `meta_list` and `meta_detail` means an active, non-stale lock. The service writes `meta.json` only while it holds the lock, and releases it after each write. A sequence that finds an active lock another process wrote ends without writing anything; one the service itself holds for a short change-detection write is waited for, up to 10 seconds, and the sequence ends the same way if it is still held then.

**Symptom:** `meta_list` shows locked entities that never unlock **Cause:** A previous synthesis crashed, or another process left a `.lock` **Fix:**

1. Check lock: `meta_detail <path>`: look for `locked: true`; `meta_queue` with action `list` shows whether a sequence is running on it (`current`)
2. Locks expire after 30 minutes, and a service restart removes them
3. For immediate unlock: `jeeves-meta unlock <path>` or delete `.meta/.lock` manually. Do not unlock a meta that `current` shows running

### Executor timeouts

**Symptom:** `meta_detail` shows `meta._error` with code `TIMEOUT` **Cause:** Subprocess took longer than configured timeout **Note:** The engine attempts partial recovery on builder timeouts. If the builder wrote partial output with an advanced `_state`, the state is saved (preserving existing content) and the error is recorded. This means progressive work is not lost on timeout — only the content update is skipped. **Fix:**

1. Check if `_state` advanced (partial recovery succeeded) — subsequent cycles can continue from where the builder left off
2. Check the gateway's `agents.defaults.subagents.runTimeoutSeconds` setting and increase it if needed
3. Check if the LLM provider is slow or rate-limited
4. Check scope size: large scopes with many files take longer

### LLM errors in synthesis phases

**Symptom:** `meta_detail` shows `meta._error` with step/code/message, and `phaseState` shows `failed` for one or more phases. **Cause:** Subprocess failed (API error, malformed output, rate limit) **Fix:**

1. Check error details: `meta_detail <path>` — `meta._error.step` tells you which phase failed; `phaseState` shows the exact state of each phase
2. Failed phases are **automatically retried** on the next scheduler tick (promoted from `failed` → `pending`). Only the failed phase reruns — other phases are untouched (surgical retry).
3. Architect failure: the architect is retried before the builder runs again
4. `EMPTY_BRIEF`: the architect returned an empty brief; `meta._emptyBrief` counts consecutive ones with the output length and tokens. At `emptyBriefRetries` (default 3) the code becomes `EMPTY_BRIEF_REJECTED` and the meta is not retried until its inputs change or `meta_trigger` lifts it
5. `NO_OUTPUT`: the session left no output file and no text; retried normally
6. `INVALID_DECLINE`: the builder declined although its brief changed or the meta has no content; the next build is not offered the decline
7. Builder failure: meta stays stale, retried next tick automatically
8. Critic failure: content saved without feedback, not critical

### Discovery returns wrong/stale results

**Symptom:** `meta_list` shows old metas or misses new ones **Cause:** Virtual rules not re-registered after config change, or watcher not yet indexed new files. (A watcher restart alone is handled: the service re-registers its rules within `watcherHealthIntervalMs`, default 60 s, unless that is set to 0.) **Fix:**

1. If `metaProperty` changed: restart meta service + `watcher_reindex` (scope: rules)
2. If new `.meta/` directory: wait for chokidar detection (seconds) or trigger `watcher_reindex` (scope: full)
3. Verify with `watcher_scan`: query for the expected properties to confirm the watcher has the right metadata on the points

**Symptom:** `watcher_search` returns `.meta/archive/` snapshots **Cause:** The watcher indexes every file under its watch paths whether or not a rule matches it, so archive snapshots stay indexed (untagged since service 0.21.0) until the watcher ignores them **Fix:**

1. Add `**/.meta/archive/**` to the watcher's `watch.ignored`, keeping the entries already there. If `ignored` is unset, list the defaults with it (the watcher's `**/node_modules/**` and the `init` template's `**/.git/**` and `**/.jeeves-watcher/**`), since setting the list replaces the default
2. Remove the indexed snapshots: `watcher_reindex` with scope `prune`, or, on a large corpus, delete the points with a path filter on `.meta/archive/`
3. Regenerating the watcher config with jeeves-tools before jeeves-tools#265 ships drops the entry again; re-add it

## Gotchas

- `meta_trigger` runs a full cycle: the phases the meta owes run back to back in one sequence. Use `meta_queue` (`current`) or `meta_detail` (`phaseState`) to follow its progress.
- A meta whose `.lock` another process holds is skipped: its sequence ends at `info` without running a phase, and is picked again on a later tick.
- A report channel whose archive has an enabled meta makes the service synthesize its own progress log, at full token cost. Disable that meta (see Progress Reporting).
- First-run quality is lower — the feedback loop needs 2-3 cycles to calibrate.
- Changing `metaProperty` requires both a meta service restart AND a watcher reindex. The service restart re-registers virtual rules; the reindex retags existing points.
- Built-in architect and critic prompts ship with the package and cannot be overridden via config.
- All prompts (built-in and per-meta `_architect`/`_critic`) are compiled as Handlebars templates. Avoid using `{{` in prompt text unless you intend template variable resolution. Escape with `\{{` for literal double-braces.
- The synthesis queue is single-threaded with three layers: `current` (the running sequence's phase), `pending` (entries waiting to run, triggered or scheduled, in the order they were queued), and `automatic` (scheduler-computed candidates). Pending entries are processed before automatic candidates.
- The scheduler uses adaptive backoff: if no stale candidates are found, it doubles the skip interval (max 4×), so at the hourly default a quiet instance checks at least every 4 hours. Backoff resets after any successful phase execution (not just full-cycle completion) and when auto-seed creates a meta.
- A tick that fires while a sequence is running only auto-seeds, then skips; one catch-up tick runs as that sequence ends, so a sequence longer than the schedule interval costs no tick.
- `meta_status` `stats.totalSyntheses` counts completed cycles since the service started, not phases; `totalErrors` and `totalTokens` count phases.
- All CLI commands except `start` require the service to be running (they call the HTTP API).

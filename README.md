# jeeves-meta

Knowledge synthesis engine for the Jeeves platform. Transforms raw data archives into concise, queryable meta-analyses through a three-step LLM pipeline: **Architect** → **Builder** → **Critic**.

## Overview

jeeves-meta is an HTTP service that discovers `.meta/` directories via the jeeves-watcher filesystem walk endpoint (`POST /walk`), builds an ownership tree, and schedules synthesis using a **phase-state machine**. Each meta tracks its three phases independently, and the scheduler picks one meta per tick across the entire corpus (by the phase it owes: critic > builder > architect priority) and runs every phase it owes back to back, a full cycle. The three phases:

1. **Architect** — analyzes data shape and crafts a task brief with search strategies
2. **Builder** — executes the brief, queries the semantic index, and produces a synthesis
3. **Critic** — spot-checks claims, evaluates against steering prompts, and provides feedback

Results are written to `.meta/meta.json` files with full archive history, enabling self-improving feedback loops. Failed phases are surgically retried without re-running the full pipeline.

Metas can declare explicit cross-references (`_crossRefs`) to other metas, forming a heterarchical mesh that enables organizational views across source domains.

## Packages

| Package | Description |
| --- | --- |
| [`@karmaniverous/jeeves-meta-core`](packages/core/README.md) | Shared types, schemas, the endpoint catalog (`META_CATALOG`), OpenAPI document and error codes |
| [`@karmaniverous/jeeves-meta-sdk`](packages/sdk/README.md) | Typed client for the HTTP API, built from the catalog |
| [`@karmaniverous/jeeves-meta`](packages/service/README.md) | HTTP service — Fastify API, built-in scheduler, synthesis queue, CLI |
| [`@karmaniverous/jeeves-meta-openclaw`](packages/openclaw/README.md) | Standard OpenClaw plugin — tools on the SDK, lazy `configRoot` |

## Architecture

![Service Architecture](diagrams/assets/service-architecture.png)

- **jeeves-meta service** runs as a standalone HTTP service (NSSM/systemd/launchd)
- **Built-in scheduler** (croner-based) discovers stale candidates via phase-state machine and enqueues one meta per tick, which runs a full cycle
- **GatewayExecutor** spawns LLM sessions via the OpenClaw gateway `/tools/invoke` endpoint
- **jeeves-watcher** provides filesystem enumeration (`POST /walk`) and hosts virtual inference rules
- **OpenClaw plugin** calls the service through the SDK — all logic lives in the service

## Synthesis Data Flow

![Data Flow](diagrams/assets/data-flow.png)

## Quick Start

### Install and start the service

```bash
npm install -g @karmaniverous/jeeves-meta

# Print NSSM/systemd/launchd install instructions
jeeves-meta service install --config /path/to/jeeves-meta/config.json

# Or start directly
jeeves-meta start --config /path/to/jeeves-meta/config.json
```

### CLI commands

```bash
jeeves-meta status                    # service health + queue state
jeeves-meta list                      # list all metas with summary
jeeves-meta detail <path>             # full detail for a single meta
jeeves-meta preview                   # forecast the next synthesis
jeeves-meta synthesize                # enqueue synthesis
jeeves-meta seed <path>               # create .meta/ for a new path
jeeves-meta unlock <path>             # remove stale .lock file
jeeves-meta config                    # query active config (supports JSONPath)
jeeves-meta service start|stop|status|install|remove
```

### As an OpenClaw plugin

Install the plugin package. Twelve tools become available to the agent:

- `meta_status` — service health, version, uptime
- `meta_config` — query service configuration with optional JSONPath
- `meta_config_apply` — apply config patches to the running service
- `meta_service` — manage the system service (install/start/stop/restart/status)
- `meta_list` — list metas with summary stats and filtering
- `meta_detail` — full detail for a single meta with optional archive history
- `meta_trigger` — manually trigger synthesis (enqueues work)
- `meta_preview` — forecast of the next synthesis and the inputs it would use, saving nothing
- `meta_seed` — create `.meta/` directory for a new path (with optional cross-refs and steer)
- `meta_unlock` — remove stale `.lock` from a meta entity
- `meta_queue` — queue management: list pending, clear queue, abort current synthesis
- `meta_update` — update user-settable reserved properties (`_steer`, `_emphasis`, `_depth`, `_crossRefs`, `_disabled`)

## Configuration

Minimal config (built-in prompts, default schedule):

```json
{
  "watcherUrl": "http://localhost:1936",
  "gatewayUrl": "http://127.0.0.1:18789",
  "gatewayApiKey": "your-api-key"
}
```

Full example with all optional fields:

```json
{
  "watcherUrl": "http://localhost:1936",
  "gatewayUrl": "http://127.0.0.1:18789",
  "gatewayApiKey": "your-api-key",
  "defaultArchitect": "@file:prompts/architect.md",
  "defaultCritic": "@file:prompts/critic.md",
  "port": 1938,
  "schedule": "0 * * * *",
  "reportChannel": "C0AK9D0GL5A",
  "metaProperty": { "_meta": "current" },
  "logging": { "level": "info" }
}
```

See the [Configuration Guide](packages/service/guides/configuration.md) for all fields and defaults.

## Development

```bash
npm install
npm run verify      # every check: format, lint, types, unused code, tests, builds, docs
npm run build       # build every package
npm test            # run all tests
npm run docs        # generate TypeDoc documentation
```

The tooling and its configs come from [`@karmaniverous/repo-tools`](https://github.com/karmaniverous/repo-tools), and CI from [`karmaniverous/ci`](https://github.com/karmaniverous/ci). To release a package, run `npm run release` in its folder; see [Releasing](https://github.com/karmaniverous/repo-tools#releasing).

A package that depends on another one here can't be released until its range accepts that one's new version. After releasing the other package, run this in the dependent package's folder; it waits for npm to show the new version, then raises the range and commits it. Push that commit before you release the dependent package:

```bash
npm run check-siblings -- --fix --commit
```

## Documentation

- **[Service Guides](packages/service/guides/index.md)** — concepts, configuration, orchestration, scheduling, architecture
- **[CLI Reference](packages/service/guides/cli.md)** — all CLI commands with usage
- **[Migrating to 0.20](packages/service/guides/migrating-to-0.20.md)** — error codes, request validation, Node.js 24.22.2
- **[Migrating to 0.21](packages/service/guides/migrating-to-0.21.md)** — change detection, `defaultSteer`, archives from disk and the watcher clean-up, what to review
- **[Migrating to 0.24](packages/service/guides/migrating-to-0.24.md)** — `pathPrefix` takes a full directory path
- **[Plugin Guides](packages/openclaw/guides/index.md)** — setup, tools reference, virtual rules

## License

BSD-3-Clause

---

Built for you with ❤️ on Bali! Find more great tools & templates on [my GitHub Profile](https://github.com/karmaniverous).

Need a team that builds like this? [John Galt Services](https://johngalt.id) gets it done fast, right, and for less than you'd expect.

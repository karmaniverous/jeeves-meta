---
title: Service Guides
children:
  - ./concepts.md
  - ./configuration.md
  - ./orchestration.md
  - ./scheduling.md
  - ./architecture.md
  - ./cli.md
  - ./migrating-to-0.20.md
  - ./migrating-to-0.21.md
  - ./migrating-to-0.24.md
  - ../CHANGELOG.md
---

# Service Guides

- [Concepts](./concepts.md) — Meta entities, ownership trees, synthesis cycles, cross-references, and progressive synthesis.
- [Configuration](./configuration.md) — All config fields with defaults, hot-reload behavior, environment variable substitution, and prompt system.
- [Orchestration](./orchestration.md) — Phase-state machine transitions, per-tick orchestration, error handling, and lock staging.
- [Scheduling](./scheduling.md) — Weighted staleness formula, adaptive backoff, and queue processing.
- [Architecture](./architecture.md) — Service components, data flow, virtual rules, and port allocation.
- [CLI Reference](./cli.md) — All commands with usage.
- [Migrating to 0.20](./migrating-to-0.20.md) — Error codes, request validation and the Node.js floor in 0.20.
- [Migrating to 0.21](./migrating-to-0.21.md) — Change detection against what each phase ran with, `defaultSteer`, and what to review in 0.21.
- [Migrating to 0.24](./migrating-to-0.24.md) — `pathPrefix` takes a full directory path.
- [Changelog](../CHANGELOG.md) — Release history for `@karmaniverous/jeeves-meta`.

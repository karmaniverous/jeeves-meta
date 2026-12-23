# AGENTS.md

Standing rules for any agent working in this repository.

## Authority

- The jeeves-meta product spec is the authority for design. Its Next Version section, once locked, lists the tasks in order and the PR each belongs to; do them one at a time, in that order.
- For 0.21.0 the PRs are A, B, C1, C2, D and E (spec §4.1.5), in that order. Each has its own branch from an up-to-date `main` and is merged before the next one branches.
- Two kinds of change fall outside that sequence:
  - the release commits that move internal package ranges after each package's release (spec §4.1.6), committed and pushed before the next package is released;
  - a fix PR for a failure found in the reference-host run (Release Sequence step 2), once the spec has a dev-plan row for it.
- Never reverse an owner decision recorded in the spec. If one looks wrong, stop and report.

## Commits

- Lefthook runs on commit: it refuses a branch name outside the GitHub-flow policy (`feature/…`, `bugfix/…`, `chore/…`, `docs/…`, …, no dots) and adds the issue prefix from the branch name.
- Every commit message starts with the branch's issue prefix (for example `[234] `) followed by a conventional-commit type: `[234] feat(service): ...`.
- Breaking commits carry a `BREAKING CHANGE:` footer that points at the migration guide.
- Commit and push immediately after every commit. Never force-push.

## Lint and Tests

- Never use `eslint-disable` in production code.
- In tests only, `eslint-disable-next-line <rule> -- <why>` is allowed when the test cannot be written another way; list every such line in the PR description.
- No lint `ignores` and no rules turned off for tests.
- No trivial tests. Every new module is covered, and a test must fail if the behaviour it covers breaks.

## Before Every Push

- Run `npm run verify` at the root, with zero errors and zero warnings (see [Shared gates](#shared-gates)).
- Run `gh pr list --head <branch> --repo karmaniverous/jeeves-meta --json number,state`. Push only if the PR is `OPEN` or there is no PR yet.

## Docs

- README, guides and skill docs change in the same commit series as the code they describe.

## Code Shape

- Files stay at or under 300 lines.
- SOLID and DRY.
- Schema-first Zod: schemas define shapes; types derive from them.

## Dependencies

- Add only the runtime dependencies the spec names, with the range the spec gives.

## Wire Baseline

- `packages/service/src/test/wire/wire-0.19.0.json` records what service 0.19.0 sends for every scenario in `src/test/wire/scenarios.ts`; `src/api/wireBaseline.test.ts` replays them. A changed reply must be listed in `src/test/wire/departures.ts`.
- Re-record the baseline from the release itself with `npm run wire:capture` (in `packages/service`), never by hand.

<!-- repo-tools: managed block start (do not edit) -->

## Shared gates

`npm run verify` is the one definition of green: run it before every push. It checks the synced files, formatting, lint, types and unused code, then tests and builds, and in a repository with workspaces runs each package's own `verify`. The scripts in `package.json` show exactly what it runs. Add this repository's own gates in `verify:repo`.

Every gate passes with zero errors and zero warnings. Never weaken a gate to pass it: fix the code. CI runs the commands that the repository's CI workflow lists.

Synced files are written by `npm run sync`. Edit only the lines outside a managed block; change shared content in `repo-tools` itself.

<!-- repo-tools: managed block end -->

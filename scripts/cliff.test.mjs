/**
 * Tests for each package's git-cliff config (#252), run with `node --test`.
 * A release whose only change is a dependency update must still get a
 * `## [<version>]` CHANGELOG section and non-empty release notes. Each case
 * builds a throwaway repository holding one package's `cliff.toml`, its
 * release history as release-it leaves it (a tagged `chore: release …`
 * commit per version, one version with no other change) and one
 * `chore(deps)` commit (with the branch prefix the commit hook adds), then
 * runs that package's own release-it commands. Release commits keep their
 * version's section but are not listed; a version with no other change says
 * so. A hand-written commit that merely starts `chore: release` is listed.
 *
 * The guarantee covers commits under `packages/<pkg>/`, which is all a
 * package's `cliff.toml` reads (`include_paths`): a release whose only change
 * is outside it, such as a root lockfile refresh within existing ranges,
 * still gets no section.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const gitCliff = path.join(root, 'node_modules', '.bin', 'git-cliff');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cliff-'));

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/**
 * Git settings for the fixture repositories, so a developer's global config
 * (identity, signing) cannot change or break them.
 */
const GIT_CONFIG = [
  'user.name=test',
  'user.email=test@example.com',
  'commit.gpgsign=false',
  'tag.gpgSign=false',
].flatMap((setting) => ['-c', setting]);

/** Run git in a fixture repository. */
function git(cwd, ...args) {
  execFileSync('git', [...GIT_CONFIG, ...args], { cwd, stdio: 'pipe' });
}

/**
 * Run a release-it hook command (`npx git-cliff …`) with the local
 * git-cliff binary, `${version}` substituted, from the package directory.
 */
function runHook(command, version, cwd) {
  const args = command
    .replaceAll('${version}', version)
    .replace(/^npx git-cliff /u, '')
    .split(' ');
  return execFileSync(gitCliff, args, { cwd, encoding: 'utf8' });
}

/**
 * A repository with `packages/<dir>` released at 0.1.0, released again at
 * 0.1.1 with no other change, then changed only by a dependency update.
 * Each release is a tagged `chore: release …` commit, as release-it makes
 * it. Returns the package directory.
 */
function dependencyOnlyRelease(dir, name, repoName = dir) {
  const repo = path.join(tmp, repoName);
  const pkgDir = path.join(repo, 'packages', dir);
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.copyFileSync(
    path.join(root, 'packages', dir, 'cliff.toml'),
    path.join(pkgDir, 'cliff.toml'),
  );
  const manifest = path.join(pkgDir, 'package.json');
  fs.writeFileSync(manifest, '{"dependencies":{"zod":"^4.0.0"}}\n');
  git(repo, 'init', '-q');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'feat: first feature');
  for (const version of ['0.1.0', '0.1.1']) {
    fs.writeFileSync(path.join(pkgDir, 'VERSION'), `${version}\n`);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', `chore: release ${name} v${version}`);
    git(repo, 'tag', `${dir}/${version}`);
  }
  fs.writeFileSync(manifest, '{"dependencies":{"zod":"^4.1.0"}}\n');
  git(repo, 'commit', '-q', '-am', '[256] chore(deps): update zod to ^4.1.0');
  return pkgDir;
}

describe('a dependency-only release', () => {
  for (const dir of ['core', 'sdk', 'service', 'openclaw']) {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8'),
    );
    const release = pkg['release-it'];

    it(`gets a CHANGELOG section and release notes in ${dir}`, () => {
      const pkgDir = dependencyOnlyRelease(dir, pkg.name);

      const changelogCommand = release.hooks['before:npm:release'].find((c) =>
        c.startsWith('npx git-cliff '),
      );
      runHook(changelogCommand, '0.2.0', pkgDir);
      const changelog = fs.readFileSync(
        path.join(pkgDir, 'CHANGELOG.md'),
        'utf8',
      );
      assert.match(changelog, /^## \[0\.2\.0\] - \d{4}-\d{2}-\d{2}$/mu);
      const section = changelog.split(/^## \[0\.1\.1\]/mu)[0];
      assert.match(section, /^### 📦 Dependencies$/mu);
      assert.match(section, /^- \*\(deps\)\* Update zod to \^4\.1\.0$/mu);
      assert.doesNotMatch(section, /No changes to this package/u);
      // A release with no change but its release commit keeps its section,
      // which says so; no release commit is listed anywhere.
      assert.match(changelog, /^## \[0\.1\.1\] - \d{4}-\d{2}-\d{2}$/mu);
      const releaseOnly = changelog
        .split(/^## \[0\.1\.1\][^\n]*\n/mu)[1]
        .split(/^## \[0\.1\.0\]/mu)[0];
      assert.equal(releaseOnly.trim(), 'No changes to this package.');
      // A version with changes besides its release commit lists them, with
      // no placeholder.
      const firstRelease = changelog.split(/^## \[0\.1\.0\][^\n]*\n/mu)[1];
      assert.match(firstRelease, /^- First feature$/mu);
      assert.doesNotMatch(firstRelease, /No changes to this package/u);
      assert.match(changelog, /^## \[0\.1\.0\] - \d{4}-\d{2}-\d{2}$/mu);
      assert.doesNotMatch(changelog, /Release @karmaniverous|chore: release/u);

      const notes = runHook(release.github.releaseNotes, '0.2.0', pkgDir);
      assert.match(notes, /^### 📦 Dependencies$/mu);
      assert.match(notes, /Update zod to \^4\.1\.0/u);

      // A release with no commits in the package path still gets
      // non-empty release notes.
      git(pkgDir, 'tag', `${dir}/0.2.0`);
      const emptyNotes = runHook(release.github.releaseNotes, '0.3.0', pkgDir);
      assert.equal(
        emptyNotes.replace(/^## \[0\.3\.0\][^\n]*\n/u, '').trim(),
        'No changes to this package.',
      );
    });

    it(`lists a hand-written commit starting "chore: release" in ${dir}`, () => {
      const pkgDir = dependencyOnlyRelease(dir, pkg.name, `${dir}-manual`);
      fs.writeFileSync(path.join(pkgDir, 'README.md'), '# Release checklist\n');
      git(pkgDir, 'add', '-A');
      git(
        pkgDir,
        'commit',
        '-q',
        '-m',
        '[256] chore: release checklist in the README',
      );

      const notes = runHook(release.github.releaseNotes, '0.2.0', pkgDir);
      assert.match(notes, /^### ⚙️ Miscellaneous Tasks$/mu);
      assert.match(notes, /^- Release checklist in the README$/mu);
    });
  }
});

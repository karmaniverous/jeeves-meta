/**
 * Rollup config: the shared preset from `@karmaniverous/repo-tools`, for the
 * `jeeves-meta` command, with its built-in prompts copied beside it.
 *
 * @module
 */
import { readFileSync } from 'node:fs';

import { createRollupConfig } from '@karmaniverous/repo-tools/rollup';
import type { Plugin } from 'rollup';
import copyPlugin from 'rollup-plugin-copy';

const PROMPT_FILES = ['architect.md', 'critic.md'];

/**
 * Build-time assertion: the published bundle reads its built-in prompts from
 * `dist/prompts`, so fail the build if the copy is missing or stale.
 */
const verifyPrompts = (): Plugin => ({
  name: 'verify-prompts',
  writeBundle() {
    for (const file of PROMPT_FILES) {
      const built = readFileSync(`dist/prompts/${file}`, 'utf8');
      if (built !== readFileSync(`src/prompts/${file}`, 'utf8')) {
        this.error(`dist/prompts/${file} does not match src/prompts/${file}`);
      }
    }
  },
});

export default createRollupConfig({
  bin: { 'jeeves-meta': 'src/cli.ts' },
  plugins: () => [
    // The bundled prompt loader (src/prompts/index.ts) reads `<package root>/dist/prompts`.
    copyPlugin({
      targets: [{ src: 'src/prompts/*.md', dest: 'dist/prompts' }],
    }),
    verifyPrompts(),
  ],
});

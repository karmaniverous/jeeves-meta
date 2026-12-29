/**
 * Test for finding the prompts in the released build.
 *
 * @module prompts/index.test
 */

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { resolvePromptDir } from './index.js';

const srcPromptDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(srcPromptDir, '..', '..');

describe('resolvePromptDir', () => {
  it(
    'maps the bundled CLI module to dist/prompts',
    {
      meta: {
        harm: 'broken-upgrade',
        catches:
          'The released build looks for its prompts in the wrong folder, so every rebuild fails.',
      },
    },
    () => {
      expect(
        resolvePromptDir(
          join(packageRoot, 'dist', 'cli', 'jeeves-meta', 'index.js'),
        ),
      ).toBe(join(packageRoot, 'dist', 'prompts'));
    },
  );
});

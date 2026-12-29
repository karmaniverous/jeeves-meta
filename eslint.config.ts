/**
 * ESLint config: the shared level from `@karmaniverous/repo-tools`. Seeded
 * once; this file is the repo's to change.
 *
 * @module
 */
import { createEslintConfig } from '@karmaniverous/repo-tools/eslint';

export default createEslintConfig({
  tsconfigRootDir: import.meta.dirname,
  // Every test says which harm and which bug it is for (AGENTS.md, Tests).
  justifyTests: true,
  rules: {
    // The gateway poll in the service is a `while (true)` loop.
    '@typescript-eslint/no-unnecessary-condition': [
      'error',
      { allowConstantLoopConditions: true },
    ],
  },
});

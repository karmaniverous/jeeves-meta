/**
 * Copies each skill directory (SKILL.md plus any references/ and scripts/)
 * to dist/skills/ for plugin packaging.
 */

/* global console */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = path.join(ROOT, 'skills');
const DIST_DIR = path.join(ROOT, 'dist', 'skills');

for (const entry of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;

  const srcDir = path.join(SKILLS_DIR, entry.name);
  if (!fs.existsSync(path.join(srcDir, 'SKILL.md'))) continue;

  const outDir = path.join(DIST_DIR, entry.name);
  fs.cpSync(srcDir, outDir, { recursive: true });

  console.log('Copied: dist/skills/' + entry.name + '/');
}

/**
 * Copies skill files to dist/skills/ for plugin packaging. Fails on a skill
 * whose header OpenClaw can't read: it would skip the skill without a word.
 */

/* global console */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateSkillFrontmatter } from '@karmaniverous/jeeves';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = path.join(ROOT, 'skills');
const DIST_DIR = path.join(ROOT, 'dist', 'skills');

for (const entry of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;

  const srcFile = path.join(SKILLS_DIR, entry.name, 'SKILL.md');
  if (!fs.existsSync(srcFile)) continue;

  validateSkillFrontmatter(fs.readFileSync(srcFile, 'utf8'));

  const outDir = path.join(DIST_DIR, entry.name);
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(srcFile, path.join(outDir, 'SKILL.md'));

  console.log('Copied: dist/skills/' + entry.name + '/SKILL.md');
}

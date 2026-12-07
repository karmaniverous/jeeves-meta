/**
 * Static checks on the published plugin manifest and skill.
 *
 * @module manifest.test
 */

import { readFileSync } from 'node:fs';

import { validateSkillFrontmatter } from '@karmaniverous/jeeves';
import { describe, expect, it } from 'vitest';

interface Manifest {
  id: string;
  skills: string[];
  configSchema: {
    additionalProperties: boolean;
    properties: Record<string, Record<string, unknown>>;
  };
}

const manifest = JSON.parse(
  readFileSync('openclaw.plugin.json', 'utf-8'),
) as Manifest;

describe('openclaw.plugin.json', () => {
  it('declares configRoot without a default', () => {
    const { configRoot } = manifest.configSchema.properties;
    expect(configRoot).toMatchObject({ type: 'string' });
    expect(configRoot).not.toHaveProperty('default');
  });

  it('declares apiUrl with the local default port', () => {
    expect(manifest.configSchema.properties['apiUrl']).toMatchObject({
      type: 'string',
      default: 'http://127.0.0.1:1938',
    });
  });

  it('rejects unknown config keys', () => {
    expect(manifest.configSchema.additionalProperties).toBe(false);
  });

  it('ships the jeeves-meta skill from dist', () => {
    expect(manifest.skills).toEqual(['dist/skills/jeeves-meta']);
  });
});

/**
 * OpenClaw cuts every catalog description to a compact form once the full
 * skills catalog exceeds `skills.limits.maxSkillsPromptChars`, so the
 * description stays short: trigger words, no filler.
 */
const MAX_DESCRIPTION_CHARS = 160;

describe('skills/jeeves-meta/SKILL.md', () => {
  const content = readFileSync('skills/jeeves-meta/SKILL.md', 'utf-8');

  it('has name and description frontmatter', () => {
    expect(validateSkillFrontmatter(content)).toMatchObject({
      name: 'jeeves-meta',
    });
  });

  it(`keeps its description within ${String(MAX_DESCRIPTION_CHARS)} characters`, () => {
    expect(
      validateSkillFrontmatter(content).description.length,
    ).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS);
  });
});

describe('skills/jeeves-meta/SKILL.md content', () => {
  const content = readFileSync('skills/jeeves-meta/SKILL.md', 'utf-8');

  /** The text of a `###` section, up to the next heading. */
  const section = (title: string): string => {
    const start = content.indexOf(`### ${title}\n`);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = content.slice(start + title.length + 5);
    const end = rest.search(/^#{2,3} /m);
    return end === -1 ? rest : rest.slice(0, end);
  };

  it('gives the report-channel exclusion and its procedure (#241)', () => {
    const progress = section('Progress Reporting');
    for (const required of [
      'dedicated report channel',
      '`meta_list` with `pathPrefix`',
      '`meta_update`',
      'updates: { _disabled: true }',
      '`meta_seed`',
    ]) {
      expect(progress).toContain(required);
    }
    expect(progress).toMatch(
      /no `autoSeed` rule.*seeds directories inside the channel's archive/,
    );
    expect(content).toMatch(/^\| `reportTarget` \|.*see Progress Reporting/m);
  });

  it('names API output phaseState; _phaseState only for the stored field', () => {
    const toolOutput = /`meta_(list|detail|preview|trigger)[` ]/;
    const misnamed = content
      .split('\n')
      .filter(
        (line) =>
          /(^|[^.])`_phaseState`/.test(line) &&
          toolOutput.test(line) &&
          !line.includes('meta.json'),
      );
    expect(misnamed).toEqual([]);
    for (const tool of ['meta_list', 'meta_detail', 'meta_preview']) {
      expect(section(tool)).toContain('`phaseState`');
    }
  });

  it('documents rule re-registration and plugin isolation (#223)', () => {
    expect(section('Meta Discovery')).toMatch(
      /`watcherHealthIntervalMs`.*registers the rules again/,
    );
    expect(content).toContain(
      "**Plugin isolation.** The plugin talks only to the meta service's HTTP API",
    );
  });
});

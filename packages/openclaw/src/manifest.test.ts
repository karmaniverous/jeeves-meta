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
    expect(manifest.configSchema.properties.apiUrl).toMatchObject({
      type: 'string',
      default: 'http://127.0.0.1:1938',
    });
  });

  it('rejects unknown config keys', () => {
    expect(manifest.configSchema.additionalProperties).toBe(false);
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

  /** The text of a section (`###` by default), up to the next heading. */
  const section = (title: string, heading = '###'): string => {
    const marker = `${heading} ${title}\n`;
    const start = content.indexOf(marker);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = content.slice(start + marker.length);
    const end = rest.search(/^#{2,3} /m);
    return end === -1 ? rest : rest.slice(0, end);
  };

  it('names API output phaseState; _phaseState only for the stored field', () => {
    // The stored field `_phaseState` is explained in the two concept sections.
    // Elsewhere only `meta_detail` may name it, as the raw `meta._phaseState`.
    const detail = section('meta_detail');
    const elsewhere = [section('Overview', '##'), section('Key Concepts', '##')]
      .reduce((text, part) => text.replace(part, ''), content)
      .replace(detail, detail.replaceAll('`meta._phaseState`', ''));
    const misnamed = elsewhere
      .split('\n')
      .filter((line) => line.includes('_phaseState'));
    expect(misnamed).toEqual([]);
    for (const tool of ['meta_list', 'meta_detail', 'meta_preview']) {
      expect(section(tool)).toContain('`phaseState`');
    }
  });
});

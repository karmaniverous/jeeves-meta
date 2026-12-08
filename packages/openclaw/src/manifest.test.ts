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

  /** The text of a section (`###` by default), up to the next heading. */
  const section = (title: string, heading = '###'): string => {
    const marker = `${heading} ${title}\n`;
    const start = content.indexOf(marker);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = content.slice(start + marker.length);
    const end = rest.search(/^#{2,3} /m);
    return end === -1 ? rest : rest.slice(0, end);
  };

  it('gives the report-channel exclusion and its procedure (#241)', () => {
    const progress = section('Progress Reporting');
    for (const required of [
      "**Synthesis must be disabled for the report channel's archive.**",
      'Use a **dedicated report channel**',
      '`meta_list` with `pathPrefix`',
      'Disable every meta it returns: `meta_update` with each path and `updates: { _disabled: true }`',
      '`_disabled` applies to one meta, not to the metas below it.',
      "create one and disable it at once: `meta_seed` with the channel's archive directory",
      "A directory with its own meta, even a disabled one, is left out of every parent meta's scope",
    ]) {
      expect(progress).toContain(required);
    }
    expect(progress).toMatch(
      /no `autoSeed` rule.*seeds directories inside the channel's archive/,
    );
    expect(content).toMatch(
      /^\| `reportTarget` \|.*Disable synthesis of this channel's archive \(see Progress Reporting\) \|$/m,
    );
  });

  it('names API output phaseState; _phaseState only for the stored field', () => {
    // The only places `_phaseState` may appear: where it names the field
    // stored in meta.json, or the raw value at `meta._phaseState`.
    const storedField = [
      '**Phase-state machine (`_phaseState`):**',
      '**phase-state machine** (`_phaseState`)',
      'Legacy metas without `_phaseState`',
      '`_phaseState` is the field stored in `meta.json`.',
    ];
    // `meta._phaseState` (the raw value in a `meta_detail` response) only
    // where Key Concepts and `meta_detail` describe that response.
    const rawValueSections = [
      section('Key Concepts', '##'),
      section('meta_detail'),
    ];
    const rest = storedField.reduce(
      (text, phrase) => text.replaceAll(phrase, ''),
      rawValueSections.reduce(
        (text, part) =>
          text.replace(part, part.replaceAll('`meta._phaseState`', '')),
        content,
      ),
    );
    const misnamed = rest
      .split('\n')
      .filter((line) => line.includes('_phaseState'));
    expect(misnamed).toEqual([]);
    expect(section('Key Concepts', '##')).toContain(
      'report the effective state as a top-level `phaseState`',
    );
    for (const tool of ['meta_list', 'meta_detail', 'meta_preview']) {
      expect(section(tool)).toContain('`phaseState`');
    }
  });

  it('documents rule re-registration and plugin isolation (#223)', () => {
    expect(section('Meta Discovery')).toMatch(
      /`watcherHealthIntervalMs`.*registers the rules again/,
    );
    expect(content).toContain(
      "**Plugin isolation.** The plugin talks only to the meta service's HTTP API (and to the OpenClaw gateway that hosts it). The service owns the watcher client: the plugin never calls the watcher",
    );
  });

  it('documents the meta_list errorCode filter (Decision 234)', () => {
    expect(section('meta_list')).toContain(
      '`errorCode` matches `_error.code` exactly: `EMPTY_BRIEF_REJECTED` lists the metas rejected after repeated empty architect briefs, `EMPTY_BRIEF` those still retrying',
    );
    expect(content).toContain(
      '- **Finding rejected metas:** `meta_list` with `filter: { errorCode: "EMPTY_BRIEF_REJECTED" }`; `meta_trigger` lifts a rejection',
    );
  });

  it('describes archives without the meta-archive rule (#233)', () => {
    const mentions = content
      .split('\n')
      .filter((line) => line.includes('metaArchiveProperty'));
    expect(mentions).toHaveLength(2);
    for (const line of mentions) expect(line).toMatch(/ignored/i);
    expect(content).not.toContain('**/.meta/archive/*.json');
    expect(section('Minimal Config Example')).toContain(
      'A minimum viable config file requires `watcherUrl` and `metaProperty`:',
    );
    expect(section('meta_detail')).toContain(
      'Archive entries are the snapshots in `.meta/archive/`, read from disk and projected like the meta',
    );
    expect(content).toContain(
      "1. Add `**/.meta/archive/**` to the watcher's `watch.ignored`, keeping the entries already there.",
    );
  });

  it('describes a full cycle per tick and per trigger (#257)', () => {
    expect(content).not.toMatch(/one phase per tick|single phase/i);
    expect(section('meta_trigger')).toContain(
      'The meta runs a full cycle: every phase it owes, back to back, until it is fully fresh, a phase fails or the builder declines.',
    );
    expect(section('Gotchas', '##')).toContain(
      'one catch-up tick runs as that sequence ends',
    );
    expect(section('Gotchas', '##')).toContain(
      '`stats.totalSyntheses` counts completed cycles',
    );
  });

  it('documents the sequence guard and the staging lock (#223)', () => {
    expect(content).toContain(
      'While a sequence runs on a meta, the service holds it in an in-memory sequence guard',
    );
    expect(content).toContain(
      'Separately, each phase writes `.meta/.lock` while it runs',
    );
  });
});

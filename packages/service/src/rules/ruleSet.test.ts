/**
 * The rule set the service registers: `meta-current` only, whatever the
 * config's deprecated `metaArchiveProperty` says (#233, Decision 222).
 *
 * @module rules/ruleSet.test
 */

import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import type { MetaConfig } from '../schema/index.js';
import { RuleRegistrar } from './index.js';

/** Register once and return the rules the watcher received. */
async function registered(config: MetaConfig): Promise<unknown[]> {
  const registerRules = vi.fn().mockResolvedValue(undefined);
  const watcher: WatcherClient = { registerRules, walk: vi.fn() };
  await new RuleRegistrar(
    config,
    pino({ level: 'silent' }),
    watcher,
  ).register();
  expect(registerRules).toHaveBeenCalledTimes(1);
  expect(registerRules.mock.calls[0][0]).toBe('jeeves-meta');
  return registerRules.mock.calls[0][1] as unknown[];
}

describe('RuleRegistrar rule set', () => {
  it.each([
    ['without metaArchiveProperty', {}],
    [
      'with a deprecated metaArchiveProperty',
      { metaArchiveProperty: { x: 1 } },
    ],
  ])('registers meta-current only %s', async (_label, extra) => {
    const rules = await registered({
      metaProperty: { domains: ['meta'] },
      ...extra,
    } as unknown as MetaConfig);
    expect(rules.map((r) => (r as { name: string }).name)).toEqual([
      'meta-current',
    ]);
    expect(JSON.stringify(rules)).not.toContain('archive');
  });
});

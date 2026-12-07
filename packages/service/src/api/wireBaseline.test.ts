/**
 * @module api/wireBaseline.test
 * Wire freeze (spec 4.4.2, Decisions 184 and 211): every scenario in
 * `test/wire/scenarios` is replayed through the real server and must match,
 * byte for byte, what 0.19.0 sent (`test/wire/wire-0.19.0.json`), unless
 * the scenario is an approved departure (`test/wire/departures`): an error
 * reply in Fastify's standard body with its listed code, a reply that now
 * succeeds, or a 2xx body that differs only at its listed paths (`*`
 * matching every array index).
 */

import { readFileSync } from 'node:fs';
import { STATUS_CODES } from 'node:http';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { entryFor } from '../test/wire/catalogEntry.js';
import {
  WIRE_DEPARTURES,
  type WireDeparture,
} from '../test/wire/departures.js';
import { scenariosFor } from '../test/wire/scenarios.js';
import { startWireApp, type WireApp } from '../test/wire/wireApp.js';
import { runScenario } from '../test/wire/wireRun.js';
import type { WireRecord, WireScenario } from '../test/wire/wireTypes.js';

vi.mock('../configHotReload.js', () => ({
  applyHotReloadedConfig: vi.fn(),
  RESTART_REQUIRED_FIELDS: ['port', 'gatewayApiKey'],
}));

/** What 0.19.0 sent, by scenario name. */
const baseline = JSON.parse(
  readFileSync(
    new URL('../test/wire/wire-0.19.0.json', import.meta.url),
    'utf8',
  ),
) as Record<string, WireRecord>;

const wire: WireApp = await startWireApp();
const scenarios: WireScenario[] = scenariosFor(wire);
const names = scenarios.map((s) => s.name);
const unchanged = scenarios.filter((s) => !(s.name in WIRE_DEPARTURES));
const departing = scenarios.flatMap((s) => {
  const d = WIRE_DEPARTURES[s.name];
  return d === undefined ? [] : [[s.name, s, d] as const];
});

beforeAll(() => {
  wire.reset();
});

afterAll(async () => {
  await wire.close();
});

describe('wire baseline', () => {
  it('has unique scenario names, each recorded, and no stale records', () => {
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(baseline).sort()).toEqual([...names].sort());
  });

  it('lists departures only for known scenarios', () => {
    for (const name of Object.keys(WIRE_DEPARTURES))
      expect(names).toContain(name);
  });

  it.each(unchanged.map((s) => [s.name, s] as const))(
    '%s matches 0.19.0',
    async (name, scenario) => {
      expect(await runScenario(wire, scenario)).toEqual(baseline[name]);
    },
  );
});

describe('approved departures', () => {
  it.each(departing.filter(([, , d]) => d.status >= 400))(
    '%s sends the standard error body with its code',
    async (name, scenario, departure: WireDeparture) => {
      const now = await runScenario(wire, scenario);
      expect(now.body).not.toBe(baseline[name].body);
      expect(now.status).toBe(departure.status);
      expect(now.contentType).toBe('application/json; charset=utf-8');
      const body = JSON.parse(now.body) as Record<string, unknown>;
      expect(Object.keys(body)).toEqual([
        'statusCode',
        'code',
        'error',
        'message',
      ]);
      expect(body).toMatchObject({
        statusCode: now.status,
        code: departure.code,
        error: STATUS_CODES[now.status],
      });
      expect(typeof body.message).toBe('string');
    },
  );

  it.each(departing.filter(([, , d]) => d.status < 400 && !d.changed))(
    '%s now succeeds with its catalog response',
    async (name, scenario, departure: WireDeparture) => {
      const now = await runScenario(wire, scenario);
      expect(baseline[name].status).toBeGreaterThanOrEqual(400);
      expect(now.status).toBe(departure.status);
      const entry = entryFor(scenario.method, scenario.url);
      const parsed: unknown = entry?.response.parse(JSON.parse(now.body));
      expect(JSON.stringify(parsed)).toBe(now.body);
    },
  );

  it.each(departing.filter(([, , d]) => d.changed !== undefined))(
    '%s changes only its listed paths',
    async (name, scenario, departure: WireDeparture) => {
      const now = await runScenario(wire, scenario);
      const was = baseline[name];
      expect(now.status).toBe(departure.status);
      expect(was.status).toBe(departure.status);
      expect(now.contentType).toBe(was.contentType);
      const entry = entryFor(scenario.method, scenario.url);
      const parsed: unknown = entry?.response.parse(JSON.parse(now.body));
      expect(JSON.stringify(parsed)).toBe(now.body);
      const nowBody = JSON.parse(now.body) as Record<string, unknown>;
      const wasBody = JSON.parse(was.body) as Record<string, unknown>;
      // A path listed under several items is checked once.
      const listed = [
        ...new Set(Object.values(departure.changed ?? {}).flat()),
      ];
      expect(listed.length).toBeGreaterThan(0);
      for (const pattern of listed) {
        const paths = expand(nowBody, pattern);
        expect(paths.length).toBeGreaterThan(0);
        for (const path of paths) {
          expect(valueAt(nowBody, path)).not.toEqual(valueAt(wasBody, path));
          removeAt(nowBody, path);
          removeAt(wasBody, path);
        }
      }
      expect(nowBody).toEqual(wasBody);
    },
  );
});

/** A dotted path with each `*` replaced by every index found in `body`. */
function expand(body: Record<string, unknown>, pattern: string): string[] {
  const star = pattern.indexOf('*');
  if (star === -1) return [pattern];
  const head = pattern.slice(0, Math.max(0, star - 1));
  const node = head === '' ? body : valueAt(body, head);
  const keys = Array.isArray(node) ? node.map((_, i) => String(i)) : [];
  const prefix = head === '' ? '' : `${head}.`;
  return keys.flatMap((key) =>
    expand(body, `${prefix}${key}${pattern.slice(star + 1)}`),
  );
}

/** The value at a dotted path. */
function valueAt(body: Record<string, unknown>, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, key) => (node as Record<string, unknown> | undefined)?.[key],
      body,
    );
}

/** Delete the value at a dotted path. */
function removeAt(body: Record<string, unknown>, path: string): void {
  const keys = path.split('.');
  const last = keys.pop()!;
  const parent = (
    keys.length === 0 ? body : valueAt(body, keys.join('.'))
  ) as Record<string, unknown>;
  Reflect.deleteProperty(parent, last);
}

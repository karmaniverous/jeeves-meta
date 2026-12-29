/**
 * The whole service, started as the CLI starts it, with one server that
 * plays the watcher and the gateway: where it listens, that its schedule
 * reaches the gateway, and that the watcher gets its rules.
 *
 * @module bootstrap.test
 */

import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';

import { init, resetInit } from '@karmaniverous/jeeves';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { startService } from './bootstrap.js';
import { createTestMeta } from './routes/__testUtils.js';
import { makeTestConfig } from './test/testConfig.js';

let dir: string;
let peer: Server;
let base: string;
/** The gateway tools that were invoked. */
const invoked: unknown[] = [];
/** How often the service sent its rules; the first time they are refused. */
let registrations = 0;

/** What the watcher or the gateway answers. */
async function answer(req: IncomingMessage): Promise<unknown> {
  switch (req.url) {
    case '/walk': {
      const { globs } = z
        .object({ globs: z.array(z.string()) })
        .parse(await json(req));
      const file = globs[0].endsWith('/.meta/meta.json')
        ? join(dir, '.meta', 'meta.json')
        : join(dir, 'note.md');
      return { paths: [file], matchedCount: 1, scannedRoots: [dir] };
    }
    case '/rules/register':
      registrations++;
      return { source: 'jeeves-meta', registered: 1, totalVirtualRules: 1 };
    case '/tools/invoke':
      invoked.push(await json(req));
      return { ok: true, result: { details: { childSessionKey: 'k' } } };
    default:
      return {};
  }
}

/** Listen on a free port of the loopback address. */
async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bootstrap-'));
  createTestMeta(dir);
  peer = createServer((req, res) => {
    void answer(req).then((body) => {
      if (req.url === '/rules/register' && registrations === 1)
        res.statusCode = 400;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(body));
    });
  });
  const peerUrl = `http://127.0.0.1:${(await listen(peer)).toString()}`;
  const probe = createServer();
  const port = await listen(probe);
  probe.close();
  base = `:${port.toString()}`;
  const configDir = join(dir, 'config', 'jeeves-meta');
  mkdirSync(configDir, { recursive: true });
  writeFileSync(
    join(configDir, 'config.json'),
    JSON.stringify({ bindAddress: '127.0.0.1' }),
  );
  init({ workspacePath: dir, configRoot: join(dir, 'config') });
  await startService(
    makeTestConfig({
      port,
      schedule: '* * * * * *',
      watcherUrl: peerUrl,
      gatewayUrl: peerUrl,
      workspaceDir: join(dir, 'staging'),
      logging: { level: 'silent' },
    }),
  );
});

afterAll(async () => {
  const exit = vi
    .spyOn(process, 'exit')
    .mockImplementation(vi.fn<typeof process.exit>());
  process.emit('SIGTERM');
  await vi.waitUntil(() => exit.mock.calls.length > 0, { timeout: 5000 });
  exit.mockRestore();
  resetInit();
  peer.close();
  rmSync(dir, { recursive: true, force: true });
});

it(
  'listens only on the configured address',
  {
    meta: {
      harm: 'access',
      catches:
        'The service, which has no sign-in, listens on every network address although it was told to use one.',
    },
  },
  async () => {
    expect((await fetch(`http://127.0.0.1${base}/status`)).status).toBe(200);
    // Another loopback address: refused unless the service listens on all.
    await expect(fetch(`http://127.0.0.2${base}/status`)).rejects.toThrow();
  },
);

it(
  'rebuilds on its schedule',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'The service starts and answers, but its schedule or its queue never runs, so no meta is ever built.',
    },
  },
  async () => {
    await vi.waitFor(
      () => {
        expect(invoked).toContainEqual(
          expect.objectContaining({ tool: 'sessions_spawn' }),
        );
      },
      { timeout: 4000 },
    );
  },
);

it(
  'registers its rules with the watcher, again if that is refused',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'The watcher is not ready when the service starts, so it never gets the rules that make metas searchable.',
    },
  },
  async () => {
    await vi.waitFor(
      () => {
        expect(registrations).toBeGreaterThan(1);
      },
      { timeout: 4000 },
    );
  },
);

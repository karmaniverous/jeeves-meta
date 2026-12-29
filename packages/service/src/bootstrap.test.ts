/**
 * The whole service, started as the CLI starts it, with one server that
 * plays the watcher and the gateway: where it listens, and that a trigger
 * reaches the gateway.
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
  'sends a triggered rebuild to the gateway',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A trigger is answered with queued, but nothing runs the queue, so no meta is ever built.',
    },
  },
  async () => {
    const res = await vi.waitUntil(async () => {
      const reply = await fetch(`http://127.0.0.1${base}/synthesize`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: dir }),
      });
      return reply.status === 503 ? undefined : reply;
    });
    expect(res.status).toBe(202);
    await vi.waitFor(() => {
      expect(invoked).toContainEqual(
        expect.objectContaining({ tool: 'sessions_spawn' }),
      );
    });
  },
);

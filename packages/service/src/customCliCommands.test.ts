/**
 * Test for the custom CLI commands against a real config root: a command
 * that can't reach the service fails.
 *
 * @module customCliCommands.test
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resetInit } from '@karmaniverous/jeeves';
import { Command } from 'commander';
import type { FastifyInstance } from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { registerCustomCliCommands } from './customCliCommands.js';
import { createTestApp, makeTestDeps } from './routes/__testUtils.js';

let app: FastifyInstance;
let tmp: string;
/** Config root whose core config points meta at the test app. */
let configured: string;
/** Config root with no core config. */
let empty: string;

beforeAll(async () => {
  app = createTestApp(makeTestDeps());
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  tmp = mkdtempSync(join(tmpdir(), 'meta-cli-'));
  configured = join(tmp, 'configured');
  empty = join(tmp, 'empty');
  mkdirSync(join(configured, 'jeeves-core'), { recursive: true });
  mkdirSync(empty);
  writeFileSync(
    join(configured, 'jeeves-core', 'config.json'),
    JSON.stringify({ services: { meta: { url: address } } }),
  );
});

afterAll(async () => {
  await app.close();
  rmSync(tmp, { recursive: true, force: true });
});

afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  resetInit();
});

/** Run the CLI with `args`; returns what it printed. */
async function cli(...args: string[]) {
  const out = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const program = new Command().exitOverride();
  registerCustomCliCommands(program);
  await program.parseAsync(args, { from: 'user' });
  return {
    stdout: out.mock.calls.map((c) => String(c[0])).join('\n'),
    stderr: err.mock.calls.map((c) => String(c[0])).join('\n'),
    exitCode: process.exitCode,
  };
}

/** Root flags selecting config root `root` (workspace: the temp dir). */
const roots = (root: string) => ['--workspace', tmp, '--config-root', root];
describe('commands', () => {
  it(
    'prints one error line and exits 1 when the service is down',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A command that never reached the service exits 0, so the script that ran it carries on.',
      },
    },
    async () => {
      const res = await cli('list', '--port', '9', ...roots(configured));
      expect(res.stderr).toMatch(/^Error: listMetas request failed: /);
      expect(res.stderr.split('\n')).toHaveLength(1);
      expect(res.exitCode).toBe(1);
    },
  );
});

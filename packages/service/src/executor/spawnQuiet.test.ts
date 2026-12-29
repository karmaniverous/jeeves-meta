/**
 * Test that a phase's session is spawned without a completion handoff: by
 * default the gateway gives the main session a turn for every one that ends.
 *
 * @module executor/spawnQuiet.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import { installFakeGateway } from '../test/fakeGateway.js';
import { GatewayExecutor } from './GatewayExecutor.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spawn-quiet-'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

it(
  'spawns without a completion handoff to the main session',
  {
    meta: {
      harm: 'money',
      catches:
        'The end of every phase also wakes the main session, which pays for a full turn each time.',
    },
  },
  async () => {
    const gateway = installFakeGateway({ output: 'out' });
    await new GatewayExecutor({ workspaceDir: dir, pollIntervalMs: 1 }).spawn(
      'task',
    );
    const spawns = gateway.calls.filter((c) => c.tool === 'sessions_spawn');
    expect(spawns.map((c) => c.args.expectsCompletionMessage)).toEqual([false]);
  },
);

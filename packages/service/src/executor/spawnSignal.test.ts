/**
 * Tests for the executor observing a sequence's abort signal (0.21.0 Dev
 * Plan task 40; Decision 243): a signal aborted before the spawn starts no
 * session, and one aborted while the session runs ends the spawn.
 *
 * @module executor/spawnSignal.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import { installFakeGateway } from '../test/fakeGateway.js';
import { GatewayExecutor } from './GatewayExecutor.js';
import { SpawnAbortedError } from './SpawnAbortedError.js';

let dir: string;
let executor: GatewayExecutor;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spawn-signal-'));
  executor = new GatewayExecutor({
    pollIntervalMs: 1,
    stagingRetries: 0,
    workspaceDir: dir,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe('a sequence abort signal', () => {
  it('aborted before the spawn starts no session', async () => {
    const gateway = installFakeGateway({ output: 'out' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      executor.spawn('task', { signal: controller.signal }),
    ).rejects.toBeInstanceOf(SpawnAbortedError);
    expect(gateway.calls).toEqual([]);
    expect(executor.aborted).toBe(true);
  });

  it('aborted while the session runs ends the spawn', async () => {
    const controller = new AbortController();
    installFakeGateway({
      session: (poll) => {
        if (poll === 2) controller.abort();
        return { status: 'running' };
      },
    });
    await expect(
      executor.spawn('task', { signal: controller.signal }),
    ).rejects.toBeInstanceOf(SpawnAbortedError);
  });

  it('a fresh spawn without one is not aborted', async () => {
    installFakeGateway({ output: 'out' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      executor.spawn('task', { signal: controller.signal }),
    ).rejects.toThrow();
    await expect(executor.spawn('task')).resolves.toMatchObject({
      output: 'out',
    });
    expect(executor.aborted).toBe(false);
  });
});

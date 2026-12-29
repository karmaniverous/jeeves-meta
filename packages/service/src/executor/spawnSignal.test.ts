/**
 * Test for the executor observing a sequence's abort signal (Decision 243).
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
  it(
    'aborted while the session runs ends the spawn',
    {
      meta: {
        harm: 'unwanted-run',
        catches: 'A build goes on after the operator aborted it.',
      },
    },
    async () => {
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
    },
  );
});

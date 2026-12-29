/**
 * How long the executor waits for a session, and that one without output
 * fails, against a fake gateway with the shapes of the 2026-12-07 spike
 * (#213; Decisions 228, 262, 282(c), 288, 292).
 *
 * @module executor/yieldWait.test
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

import {
  FAKE_SESSION_KEY,
  installFakeGateway,
  yieldedHistory,
} from '../test/fakeGateway.js';
import { GatewayExecutor } from './GatewayExecutor.js';
import { SpawnNoOutputError } from './SpawnNoOutputError.js';
import { SpawnTimeoutError } from './SpawnTimeoutError.js';

let dir: string;
let executor: GatewayExecutor;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'yield-wait-'));
  executor = new GatewayExecutor({
    pollIntervalMs: 1,
    stagingRetries: 0,
    workspaceDir: dir,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('a listed session with no status', () => {
  it(
    'is not complete: the executor waits until it is done',
    {
      meta: {
        harm: 'money',
        catches:
          'A session that is still working counts as ended, so its work is thrown away and paid for again.',
      },
    },
    async () => {
      const gateway = installFakeGateway({
        output: '{"_content":"late"}',
        writeOnPoll: 4,
        // While it works the session is listed with no status and no tokens.
        session: (poll) => (poll < 4 ? {} : { status: 'done', totalTokens: 9 }),
        history: () => [{ role: 'assistant', content: 'I read the files.' }],
      });
      await expect(executor.spawn('task')).resolves.toEqual({
        output: '{"_content":"late"}',
        tokens: 9,
        sessionKey: FAKE_SESSION_KEY,
      });
      expect(gateway.polls()).toBe(4);
    },
  );
});

describe('the yield-aware wait', () => {
  it(
    'waits when a yielded session reads done without a file',
    {
      meta: {
        harm: 'money',
        catches:
          'A session that waits for its helpers counts as ended, so its work is thrown away and paid for again.',
      },
    },
    async () => {
      const gateway = installFakeGateway({
        output: 'brief',
        writeOnPoll: 3,
        session: () => ({ status: 'done' }),
        history: () => yieldedHistory(),
      });
      await expect(executor.spawn('task')).resolves.toMatchObject({
        output: 'brief',
      });
      expect(gateway.polls()).toBe(3);
    },
  );

  it(
    'ends at the safety valve when the file never appears',
    {
      meta: {
        harm: 'outage',
        catches:
          'A session that never ends is waited for without limit, so nothing else is rebuilt.',
      },
    },
    async () => {
      let now = Date.parse('2026-12-07T00:00:00Z');
      // Each reading steps 10 minutes: past the 1-hour valve within a few polls.
      vi.spyOn(Date, 'now').mockImplementation(() => (now += 600_000));
      installFakeGateway({
        session: () => undefined,
        history: () => yieldedHistory(),
      });
      await expect(executor.spawn('task')).rejects.toBeInstanceOf(
        SpawnTimeoutError,
      );
    },
  );
});

describe('NO_OUTPUT', () => {
  it(
    'fails a session with no output file and no assistant text',
    {
      meta: {
        harm: 'silent-failure',
        catches: 'A session that delivered nothing counts as a success.',
      },
    },
    async () => {
      const gateway = installFakeGateway({
        session: () => ({ status: 'done', totalTokens: 3 }),
        history: () => [
          { role: 'user', content: 'task' },
          { role: 'assistant', content: 'ANNOUNCE_SKIP' },
        ],
      });
      const err = await executor.spawn('task').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SpawnNoOutputError);
      expect((err as SpawnNoOutputError).code).toBe('NO_OUTPUT');
      expect(gateway.polls()).toBe(1);
    },
  );
});

it(
  'fails a session that the gateway cut off, whatever it had said so far',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'What a session said before it ran out of time counts as its answer, and becomes the brief for every later build.',
    },
  },
  async () => {
    installFakeGateway({
      session: () => ({ status: 'timeout' }),
      history: () => [{ role: 'assistant', content: 'I read the files.' }],
    });
    await expect(executor.spawn('task')).rejects.toBeInstanceOf(
      SpawnTimeoutError,
    );
  },
);

it(
  'takes the output of a session that is no longer listed',
  {
    meta: {
      harm: 'money',
      catches:
        'A session that left the list when it ended is waited for until the time limit, and its finished work is thrown away.',
    },
  },
  async () => {
    installFakeGateway({ output: 'brief', session: () => undefined });
    await expect(executor.spawn('task')).resolves.toMatchObject({
      output: 'brief',
    });
  },
);

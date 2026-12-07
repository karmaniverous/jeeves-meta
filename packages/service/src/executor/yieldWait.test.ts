/**
 * The executor's yield-aware wait and NO_OUTPUT, against a fake gateway
 * with the shapes of the 2026-12-07 spike (0.21.0 Dev Plan task 34; #213;
 * Decisions 228, 262, 282(c), 288, 292).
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
  assistant,
  FAKE_SESSION_KEY,
  installFakeGateway,
  toolCall,
  wrappedToolCall,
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
  it('is not complete: the executor waits until it is done', async () => {
    const gateway = installFakeGateway({
      output: '{"_content":"late"}',
      writeOnPoll: 4,
      // Yielded on this gateway: listed, no status, no tokens.
      session: (poll) => (poll < 4 ? {} : { status: 'done', totalTokens: 9 }),
      history: () => yieldedHistory(),
    });
    await expect(executor.spawn('task')).resolves.toEqual({
      output: '{"_content":"late"}',
      tokens: 9,
      sessionKey: FAKE_SESSION_KEY,
    });
    expect(gateway.polls()).toBe(4);
  });
});

describe('a listed session with no status, whatever its history', () => {
  it('is not complete, so no text fallback is read early', async () => {
    const gateway = installFakeGateway({
      output: 'from the file',
      writeOnPoll: 3,
      session: (poll) => (poll < 3 ? {} : { status: 'done' }),
      history: () => [
        { role: 'assistant', content: [{ type: 'text', text: 'early' }] },
      ],
    });
    await expect(executor.spawn('task')).resolves.toMatchObject({
      output: 'from the file',
    });
    expect(gateway.polls()).toBe(3);
  });
});

describe('the history the executor reads (Decision 292(b))', () => {
  it('asks for the last 10 messages, tools as includeTools false keeps them', async () => {
    const gateway = installFakeGateway({ output: 'out' });
    await executor.spawn('task');
    const reads = gateway.calls.filter((c) => c.tool === 'sessions_history');
    expect(reads.length).toBeGreaterThan(0);

    for (const read of reads)
      expect(read.args).toEqual({
        sessionKey: FAKE_SESSION_KEY,
        limit: 10,
        includeTools: false,
      });
  });

  it('reads it only once the session can be collected', async () => {
    const gateway = installFakeGateway({
      output: 'out',
      writeOnPoll: 3,
      session: (poll) =>
        poll < 3 ? { status: 'running' } : { status: 'done' },
    });
    await executor.spawn('task');
    expect(gateway.polls()).toBe(3);
    const tools = gateway.calls.map((c) => c.tool);
    expect(tools.filter((t) => t === 'sessions_history')).toHaveLength(1);
    expect(tools.at(-1)).toBe('sessions_history');
  });

  it('reads up to 500 messages for the parse-failure diagnostic', async () => {
    const gateway = installFakeGateway({
      history: () => [assistant(toolCall('sessions_yield'))],
    });
    await expect(executor.sessionToolCalls(FAKE_SESSION_KEY)).resolves.toEqual({
      sessionsSpawn: false,
      sessionsYield: true,
    });
    expect(gateway.calls).toEqual([
      {
        tool: 'sessions_history',
        args: { sessionKey: FAKE_SESSION_KEY, limit: 500, includeTools: false },
      },
    ]);
  });
});

describe('the yield-aware wait', () => {
  it('waits for the file when a yielded session drops out of the list', async () => {
    const gateway = installFakeGateway({
      output: 'brief',
      writeOnPoll: 5,
      session: () => undefined,
      history: () => yieldedHistory(),
    });
    // No tokens reported for a yielded session (Decision 292(c)).
    await expect(executor.spawn('task')).resolves.toEqual({
      output: 'brief',
      tokens: undefined,
      sessionKey: FAKE_SESSION_KEY,
    });
    expect(gateway.polls()).toBe(5);
  });

  it('waits when a yielded session reads done without a file', async () => {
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
  });

  it('recognises a yield through the deferred-tool wrapper', async () => {
    const gateway = installFakeGateway({
      output: 'brief',
      writeOnPoll: 3,
      session: () => undefined,
      history: () => [assistant(wrappedToolCall('sessions_yield'))],
    });
    await expect(executor.spawn('task')).resolves.toMatchObject({
      output: 'brief',
    });
    expect(gateway.polls()).toBe(3);
  });

  it('reads tokens when the output is collected', async () => {
    installFakeGateway({
      output: 'brief',
      writeOnPoll: 3,
      session: (poll) =>
        poll < 3 ? undefined : { status: 'done', totalTokens: 77 },
      history: () => yieldedHistory(),
    });
    await expect(executor.spawn('task')).resolves.toEqual({
      output: 'brief',
      tokens: 77,
      sessionKey: FAKE_SESSION_KEY,
    });
  });

  it('ends at the safety valve when the file never appears', async () => {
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
  });

  it('does not wait for a killed session (Decision 292(a))', async () => {
    // A file that appears later would be collected if the executor waited.
    const gateway = installFakeGateway({
      output: 'late',
      writeOnPoll: 2,
      session: () => ({ status: 'killed' }),
      history: () => yieldedHistory(),
    });
    await expect(executor.spawn('task')).rejects.toBeInstanceOf(
      SpawnNoOutputError,
    );
    expect(gateway.polls()).toBe(1);
  });

  it('does not wait once the session resumed past its yield', async () => {
    const gateway = installFakeGateway({
      session: () => ({ status: 'done', totalTokens: 5 }),
      history: () => [
        assistant(toolCall('sessions_yield')),
        { role: 'assistant', content: [{ type: 'text', text: 'the text' }] },
      ],
    });
    await expect(executor.spawn('task')).resolves.toEqual({
      output: 'the text',
      tokens: 5,
      sessionKey: FAKE_SESSION_KEY,
    });
    expect(gateway.polls()).toBe(1);
  });
});

describe('NO_OUTPUT', () => {
  it('fails a session with no output file and no assistant text', async () => {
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
  });

  it('collects an empty output file as output, not NO_OUTPUT', async () => {
    installFakeGateway({ output: '', session: () => ({ status: 'done' }) });
    await expect(executor.spawn('task')).resolves.toMatchObject({
      output: '',
    });
  });
});

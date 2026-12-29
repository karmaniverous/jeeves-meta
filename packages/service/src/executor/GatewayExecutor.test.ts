/**
 * Test for the executor's wait for a session's output file. All gateway
 * calls are mocked.
 *
 * @module executor/GatewayExecutor.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sleepAsync } from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock sleepAsync to resolve with a minimal macrotask yield (the real sleeps,
// 3 s for the first, would make every test slow). Using setTimeout(r, 0)
// instead of Promise.resolve() so the event loop yields for abort signals
// and Date.now mock updates.
vi.mock('@karmaniverous/jeeves', () => ({
  sleepAsync: vi.fn(() => new Promise<void>((r) => setTimeout(r, 0))),
}));

import { GatewayExecutor } from './GatewayExecutor.js';

const mockFetch = vi.fn();
let testDir: string;

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
  testDir = join(tmpdir(), 'gw-exec-test-' + Date.now().toString());
  mkdirSync(testDir, { recursive: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(testDir, { recursive: true, force: true });
});

function jsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: () => Promise.resolve(data),
    text: () => Promise.resolve(JSON.stringify(data)),
  };
}

/**
 * Extract the output file path from a sessions_spawn call in the mock history.
 * Returns undefined if the spawn call hasn't happened yet.
 */
function findOutputPath(): string | undefined {
  for (const call of mockFetch.mock.calls) {
    const init = call[1] as RequestInit;
    if (!init.body) continue;
    try {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      if (body.tool !== 'sessions_spawn') continue;
      const args = body.args as Record<string, unknown>;
      const task = args.task as string;
      const match = /Write tool at:\n(.+?output-[a-f0-9-]+\.json)/.exec(task);
      if (match?.[1]) return match[1];
    } catch {
      continue;
    }
  }
  return undefined;
}

interface MockHandlers {
  sessionKey: string;
  /** Called on sessions_spawn to capture/assert args. */
  onSpawn?: (args: Record<string, unknown>) => void;
  /** What sessions_history returns. Defaults to a single endTurn assistant message. */
  historyMessages?: Record<string, unknown>[];
  /** Called on sessions_history (e.g. to write the output file). */
  onHistory?: () => void;
  /** sessions_list session entries. Default: [\{ key, status: 'done' \}]. */
  sessions?: Record<string, unknown>[];
  /** session_status details. Default: \{\} (no timeout). */
  statusDetails?: Record<string, unknown>;
}

/**
 * Install a mock fetch implementation that routes common tool calls.
 * Covers: session_status, sessions_spawn, sessions_history, sessions_list.
 */
function installMock(handlers: MockHandlers) {
  mockFetch.mockImplementation((_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    const tool = body.tool as string;

    if (tool === 'session_status') {
      return jsonResponse({
        ok: true,
        result: { details: handlers.statusDetails ?? {} },
      });
    }

    if (tool === 'sessions_spawn') {
      const args = body.args as Record<string, unknown>;
      handlers.onSpawn?.(args);
      return jsonResponse({
        ok: true,
        result: { details: { childSessionKey: handlers.sessionKey } },
      });
    }

    if (tool === 'sessions_history') {
      handlers.onHistory?.();
      return jsonResponse({
        ok: true,
        result: {
          details: {
            messages: handlers.historyMessages ?? [
              { role: 'assistant', content: 'Done', stopReason: 'endTurn' },
            ],
          },
        },
      });
    }

    if (tool === 'sessions_list') {
      return jsonResponse({
        ok: true,
        result: {
          details: {
            sessions: handlers.sessions ?? [
              { key: handlers.sessionKey, status: 'done' },
            ],
          },
        },
      });
    }

    return jsonResponse({ ok: true });
  });
}

describe('GatewayExecutor.spawn', () => {
  // ── Issue #202: staging file retry loop ──

  it(
    'retries staging file read when file not immediately visible after completion',
    {
      meta: {
        harm: 'money',
        catches:
          'A finished build whose file shows up a moment late is thrown away and paid for again.',
      },
    },
    async () => {
      const executor = new GatewayExecutor({
        gatewayUrl: 'http://localhost:18789',
        pollIntervalMs: 10,
        workspaceDir: testDir,
        stagingRetries: 5,
        stagingRetryDelayMs: 99, // unique value — distinguishable from pollIntervalMs
      });

      let stagingFileWritten = false;
      let retrySleepCount = 0;

      // Override sleepAsync: write the file when the 2nd staging retry sleep fires
      const sleepMock = vi.mocked(sleepAsync);
      sleepMock.mockImplementation(async (ms?: number) => {
        if (ms === 99) {
          retrySleepCount++;
          if (retrySleepCount >= 2 && !stagingFileWritten) {
            const op = findOutputPath();
            if (op) {
              writeFileSync(op, JSON.stringify({ _content: 'Retry output' }));
              stagingFileWritten = true;
            }
          }
        }
        await new Promise<void>((r) => setTimeout(r, 0));
      });

      installMock({
        sessionKey: 'sess-staging-retry',
        sessions: [
          { key: 'sess-staging-retry', totalTokens: 300, status: 'done' },
        ],
        // No onHistory — staging file not written during poll
      });

      const result = await executor.spawn('Task');
      expect(result.output).toContain('Retry output');
      expect(retrySleepCount).toBeGreaterThanOrEqual(2);

      // Restore default mock
      sleepMock.mockImplementation(
        () => new Promise<void>((r) => setTimeout(r, 0)),
      );
    },
  );
});

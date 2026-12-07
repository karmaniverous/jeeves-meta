/**
 * A fake OpenClaw gateway for executor and phase tests: stubs `fetch`, routes
 * the `/tools/invoke` calls `GatewayExecutor` makes, and writes the
 * session's output file when the script says so. Test-only.
 *
 * Shapes follow the 2026-12-07 gateway spike (Decision 288): a yielded
 * session is listed with no `status`, may drop out of the list, and need
 * report no `totalTokens`.
 *
 * @module test/fakeGateway
 */

import { writeFileSync } from 'node:fs';

import { vi } from 'vitest';

/** One gateway history message, as `sessions_history` returns it. */
export type FakeMessage = Record<string, unknown>;

/** One `sessions_list` entry for the spawned session, or absent. */
export type FakeSession = Record<string, unknown> | undefined;

/** What the fake gateway does, by poll (1-based `sessions_history` call). */
export interface FakeGatewayScript {
  /** Output file content; omit for a session that writes no file. */
  output?: string;
  /** The poll on which the output file is written. Default 1. */
  writeOnPoll?: number;
  /** The session's `sessions_list` entry at a poll. Default `done`. */
  session?: (poll: number) => FakeSession;
  /** The session's history at a poll. Default one assistant text. */
  history?: (poll: number) => FakeMessage[];
}

/** The session key the fake gateway hands out. */
export const FAKE_SESSION_KEY = 'agent:main:subagent:fake';

/** A `toolCall` block named `name`, called directly. */
export const toolCall = (name: string): FakeMessage => ({
  type: 'toolCall',
  id: `toolu_${name}`,
  name,
  arguments: {},
});

/** A `toolCall` block calling `name` through the deferred-tool wrapper. */
export const wrappedToolCall = (name: string): FakeMessage => ({
  type: 'toolCall',
  id: `toolu_wrapped_${name}`,
  name: 'tool_call',
  arguments: { id: name, args: {} },
});

/** An assistant message holding the given content blocks. */
export const assistant = (...content: FakeMessage[]): FakeMessage => ({
  role: 'assistant',
  content,
  stopReason: 'toolUse',
});

/** The `role: "custom"` message that records a wrapped nested call. */
export const nestedCall = (name: string): FakeMessage => ({
  role: 'custom',
  customType: 'openclaw.nested-tool.v1',
  content: [
    {
      type: 'toolCall',
      id: `tool_call:toolu_wrapped_${name}:${name}:1`,
      name,
      arguments: {},
      parentToolCallId: `toolu_wrapped_${name}`,
    },
  ],
});

/** A yielded session's history: its last assistant message yields. */
export const yieldedHistory = (): FakeMessage[] => [
  { role: 'user', content: 'task' },
  assistant(toolCall('sessions_yield')),
];

const reply = (result: unknown) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve({ ok: true, result }),
  text: () => Promise.resolve(JSON.stringify({ ok: true, result })),
});

/** The fake gateway's record of what it was asked. */
export interface FakeGateway {
  /** Every invoked tool, in order, with its args. */
  calls: Array<{ tool: string; args: Record<string, unknown> }>;
  /** `sessions_history` calls so far. */
  polls: () => number;
}

/**
 * Stub `fetch` with a fake gateway that runs one script.
 *
 * @param script - What the gateway answers at each poll.
 * @returns The record of calls.
 */
export function installFakeGateway(script: FakeGatewayScript): FakeGateway {
  const calls: FakeGateway['calls'] = [];
  let polls = 0;
  let outputPath: string | undefined;

  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as {
      tool: string;
      args: Record<string, unknown>;
    };
    calls.push(body);
    switch (body.tool) {
      case 'sessions_spawn': {
        const task = body.args.task as string;
        outputPath = /Write tool at:\n(\S+)/.exec(task)?.[1];
        return reply({ details: { childSessionKey: FAKE_SESSION_KEY } });
      }
      case 'sessions_history': {
        polls++;
        if (
          script.output !== undefined &&
          outputPath &&
          polls === (script.writeOnPoll ?? 1)
        )
          writeFileSync(outputPath, script.output);
        const messages = script.history?.(polls) ?? [
          { role: 'assistant', content: 'ANNOUNCE_SKIP' },
        ];
        return reply({ details: { messages } });
      }
      case 'sessions_list': {
        const session = script.session
          ? script.session(polls)
          : { status: 'done', totalTokens: 100 };
        const sessions = session ? [{ key: FAKE_SESSION_KEY, ...session }] : [];
        return reply({ details: { sessions } });
      }
      default:
        return reply({ details: {} });
    }
  });

  return { calls, polls: () => polls };
}

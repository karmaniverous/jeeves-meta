/**
 * The OpenClaw gateway's `/tools/invoke` calls the executor makes: spawn a
 * session, read its history and its `sessions_list` entry, and read the
 * gateway's run timeout. HTTP I/O only; no polling policy.
 *
 * @module executor/gatewayClient
 */

import type { HistoryMessage } from './sessionHistory.js';

/** Messages read per `sessions_history` call: enough to reach the last assistant message (Decision 292(b)). */
export const HISTORY_LIMIT = 10;

/** Messages read for the parse-failure diagnostic: the whole of a builder session (Decision 285). */
export const DIAGNOSTIC_HISTORY_LIMIT = 500;

/** Response shape from /tools/invoke. */
interface InvokeResponse {
  ok?: boolean;
  result?: {
    details?: Record<string, unknown>;
    messages?: unknown[];
    sessions?: unknown[];
  } & Record<string, unknown>;
  error?: { message?: string };
}

/** A session's `sessions_list` status, as the executor reads it. */
export interface SessionInfo {
  /** `totalTokens`, when the gateway reports it. */
  tokens?: number;
  /** Done, completed, timed out, killed, or missing from the list. */
  completed: boolean;
  /** The gateway reported a timeout. */
  timedOut: boolean;
  /** The gateway killed the session: it will write nothing more. */
  killed?: boolean;
}

/** `sessions_list` statuses that end a session. */
const ENDED = new Set(['completed', 'done', 'timeout', 'killed']);

/** A client for the gateway's `/tools/invoke` endpoint. */
export class GatewayClient {
  constructor(
    private readonly gatewayUrl: string,
    private readonly apiKey: string | undefined,
  ) {}

  /** Invoke a gateway tool; throws on an HTTP or gateway error. */
  async invoke(
    tool: string,
    args: Record<string, unknown>,
  ): Promise<InvokeResponse> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) headers['Authorization'] = 'Bearer ' + this.apiKey;

    const res = await fetch(this.gatewayUrl + '/tools/invoke', {
      method: 'POST',
      headers,
      body: JSON.stringify({ tool, args }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        `Gateway ${tool} failed: HTTP ${res.status.toString()} - ${text}`,
      );
    }
    const data = (await res.json()) as InvokeResponse;
    if (data.ok === false || data.error) {
      throw new Error(
        `Gateway ${tool} error: ${data.error?.message ?? JSON.stringify(data)}`,
      );
    }
    return data;
  }

  /**
   * The session's history, tool calls included as the gateway keeps them
   * with `includeTools: false` (Decision 288).
   *
   * @param sessionKey - The session.
   * @param limit - How many of the latest messages.
   * @returns The messages, oldest first.
   */
  async history(
    sessionKey: string,
    limit = HISTORY_LIMIT,
  ): Promise<HistoryMessage[]> {
    const result = await this.invoke('sessions_history', {
      sessionKey,
      limit,
      includeTools: false,
    });
    return (result.result?.details?.messages ??
      result.result?.messages ??
      []) as HistoryMessage[];
  }

  /**
   * The session's status from `sessions_list`. A session missing from the
   * list counts as complete; a listed session with no `status` (a yielded
   * one, Decision 288) does not. A failed lookup counts as not complete.
   *
   * @param sessionKey - The session.
   * @returns Its status.
   */
  async sessionInfo(sessionKey: string): Promise<SessionInfo> {
    try {
      const result = await this.invoke('sessions_list', {
        limit: 200,
        messageLimit: 0,
      });
      const sessions = (result.result?.details?.sessions ??
        result.result?.sessions ??
        []) as Array<{ key: string; totalTokens?: number; status?: string }>;
      const match = sessions.find((s) => s.key === sessionKey);
      if (!match) return { completed: true, timedOut: false };
      return {
        tokens: match.totalTokens,
        completed: match.status !== undefined && ENDED.has(match.status),
        timedOut: match.status === 'timeout',
        killed: match.status === 'killed',
      };
    } catch {
      return { completed: false, timedOut: false };
    }
  }

  /**
   * The gateway's sub-agent run timeout in ms, or undefined when the query
   * fails or none is set.
   */
  async runTimeoutMs(): Promise<number | undefined> {
    try {
      const result = await this.invoke('session_status', {});
      const details = result.result?.details ?? result.result ?? {};
      const seconds = details.runTimeoutSeconds ?? details.timeout;
      if (typeof seconds === 'number' && seconds > 0) return seconds * 1000;
    } catch {
      // Unreachable, or the field is not exposed: the caller's default.
    }
    return undefined;
  }
}

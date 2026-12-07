/**
 * The builder parse-failure diagnostic (#213; Decision 285): logs at `warn`
 * the head of the raw output and whether the session called
 * `sessions_spawn` or `sessions_yield`, so a future case can be attributed.
 * Reads the session's history through the executor.
 *
 * @module orchestrator/builderDiagnostic
 */

import type { MetaExecutor } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';

/** Characters of raw output the diagnostic logs. */
export const OUTPUT_HEAD_CHARS = 500;

/**
 * Log why a builder output could not be parsed. Never throws: a failed
 * history read logs the flags as unknown.
 *
 * @param logger - The service logger, if any.
 * @param path - The meta's owner path.
 * @param rawOutput - The builder's raw output.
 * @param executor - The executor that ran the session.
 * @param sessionKey - The session, when the executor reported it.
 */
export async function logBuilderParseFailure(
  logger: MinimalLogger | undefined,
  path: string,
  rawOutput: string,
  executor: MetaExecutor,
  sessionKey: string | undefined,
): Promise<void> {
  if (!logger) return;
  const tools =
    sessionKey && executor.sessionToolCalls
      ? await executor.sessionToolCalls(sessionKey).catch(() => undefined)
      : undefined;
  logger.warn(
    {
      path,
      outputChars: rawOutput.length,
      outputHead: rawOutput.slice(0, OUTPUT_HEAD_CHARS),
      sessionsSpawn: tools?.sessionsSpawn ?? null,
      sessionsYield: tools?.sessionsYield ?? null,
    },
    'Builder output failed to parse',
  );
}

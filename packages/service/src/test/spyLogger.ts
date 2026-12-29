/**
 * A complete pino logger that prints nothing and whose calls can be
 * inspected. Test-only.
 *
 * @module test/spyLogger
 */

import { type LogFn, pino } from 'pino';
import { vi } from 'vitest';

/**
 * Create the logger.
 *
 * @returns A silent logger with a mock for each level.
 */
export const makeTestLogger = () =>
  Object.assign(pino({ level: 'silent' }), {
    trace: vi.fn<LogFn>(),
    debug: vi.fn<LogFn>(),
    info: vi.fn<LogFn>(),
    warn: vi.fn<LogFn>(),
    error: vi.fn<LogFn>(),
    fatal: vi.fn<LogFn>(),
  });

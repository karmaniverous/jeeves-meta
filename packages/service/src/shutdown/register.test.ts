/**
 * Tests for registering the shutdown handlers (0.21.0 Dev Plan task 40):
 * SIGTERM and SIGINT shut down once, whichever comes first.
 *
 * @module shutdown/register.test
 */

import type { Logger } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerShutdownHandlers } from './index.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('registerShutdownHandlers', () => {
  it('shuts down on the first signal only', async () => {
    const handlers: Record<string, () => void> = {};
    vi.spyOn(process, 'on').mockImplementation(((
      event: string,
      handler: () => void,
    ) => {
      handlers[event] = handler;
      return process;
    }) as typeof process.on);
    const exit = vi.fn();
    const close = vi.fn(() => Promise.resolve());
    registerShutdownHandlers({
      server: { close: () => Promise.resolve() },
      scheduler: null,
      queue: { close },
      logger: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      } as never as Logger,
      exit,
    });
    handlers.SIGTERM();
    handlers.SIGINT();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    }, 30_000);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

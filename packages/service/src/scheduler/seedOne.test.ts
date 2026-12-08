/**
 * Tests for the tick's auto-seed step (0.21.0 Dev Plan task 41; #231;
 * Decision 264): one seeded meta is named for direct enqueue.
 *
 * @module scheduler/seedOne.test
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import type { AutoSeedRule } from '../schema/config.js';
import { seedOne } from './seedOne.js';

const autoSeedPass = vi.hoisted(() => vi.fn());
vi.mock('../seed/index.js', () => ({ autoSeedPass }));

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const watcher = {} as WatcherClient;
const rules = [{ match: '**/*' } as AutoSeedRule];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('seedOne', () => {
  it('does nothing without rules', async () => {
    expect(await seedOne({ autoSeed: [] }, watcher, logger)).toBeNull();
    expect(autoSeedPass).not.toHaveBeenCalled();
  });

  it('names the first meta seeded', async () => {
    autoSeedPass.mockResolvedValue({ seeded: 2, paths: ['/a', '/b'] });
    expect(await seedOne({ autoSeed: rules }, watcher, logger)).toBe('/a');
    expect(logger.info).toHaveBeenCalledWith(
      { seeded: 2 },
      'Auto-seed pass completed',
    );
  });

  it('names nothing when nothing was seeded', async () => {
    autoSeedPass.mockResolvedValue({ seeded: 0, paths: [] });
    expect(await seedOne({ autoSeed: rules }, watcher, logger)).toBeNull();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('logs a failed pass at warn and names nothing', async () => {
    autoSeedPass.mockRejectedValue(new Error('watcher down'));
    expect(await seedOne({ autoSeed: rules }, watcher, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});

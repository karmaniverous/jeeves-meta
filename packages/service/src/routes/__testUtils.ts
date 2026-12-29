/**
 * Shared test utilities for route test files.
 *
 * Provides factories for RouteDeps, watcher mocks, and filesystem-based meta
 * fixtures.
 *
 * @module routes/__testUtils
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { pino } from 'pino';
import { vi } from 'vitest';

import { MetaCache } from '../cache.js';
import type { WatcherClient } from '../interfaces/index.js';
import { SynthesisQueue } from '../queue/index.js';
import { createServer } from '../server.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { makeTestConfig } from '../test/testConfig.js';
import type { RouteDeps, ServiceStats } from './index.js';

/** Default service config for tests. */
const DEFAULT_TEST_CONFIG = makeTestConfig();

/** Default service stats for tests. */
const DEFAULT_TEST_STATS: ServiceStats = {
  totalSyntheses: 0,
  totalTokens: 0,
  totalErrors: 0,
  lastCycleDurationMs: null,
  lastCycleAt: null,
};

/** Overrides for makeTestDeps — config can be partially specified. */
type TestDepsOverrides = Omit<Partial<RouteDeps>, 'config'> & {
  config?: Partial<RouteDeps['config']>;
};

/** Create a RouteDeps object with sensible test defaults. */
export function makeTestDeps(overrides: TestDepsOverrides = {}): RouteDeps {
  const { config: configOverrides, ...rest } = overrides;
  return {
    config: {
      ...DEFAULT_TEST_CONFIG,
      ...configOverrides,
    },
    logger: rest.logger ?? makeTestLogger(),
    queue: rest.queue ?? new SynthesisQueue(makeTestLogger()),
    watcher: rest.watcher ?? makeTestWatcher(),
    scheduler: rest.scheduler ?? null,
    stats: rest.stats ?? { ...DEFAULT_TEST_STATS },
    cache: rest.cache ?? new MetaCache(),
    ready: rest.ready ?? true,
    ...rest,
  };
}

/**
 * Create a mock WatcherClient that resolves walk() with given paths.
 *
 * @param metaJsonPaths - Paths to return from walk().
 */
export function makeTestWatcher(metaJsonPaths: string[] = []): WatcherClient {
  return {
    walk: vi.fn<WatcherClient['walk']>().mockResolvedValue(metaJsonPaths),
    registerRules: vi
      .fn<WatcherClient['registerRules']>()
      .mockResolvedValue(undefined),
  };
}

/** Create a mock WatcherClient that rejects walk() calls. */
export function makeFailingTestWatcher(): WatcherClient {
  return {
    walk: vi.fn().mockRejectedValue(new Error('connection refused')),
    registerRules: vi.fn().mockResolvedValue(undefined),
  };
}

/**
 * Create a .meta/meta.json on disk and return the meta.json path.
 *
 * @param ownerDir - The owner directory to create .meta/ in.
 * @param meta - Additional meta fields (merged with default _id).
 * @returns The path to the created meta.json file.
 */
export function createTestMeta(
  ownerDir: string,
  meta: Record<string, unknown> = {},
): string {
  const metaDir = join(ownerDir, '.meta');
  mkdirSync(metaDir, { recursive: true });
  writeFileSync(
    join(metaDir, 'meta.json'),
    JSON.stringify({
      _id: '550e8400-e29b-41d4-a716-446655440099',
      ...meta,
    }),
  );
  return join(metaDir, 'meta.json');
}

/**
 * The full server (all catalog routes, error handlers, readiness gate)
 * over the given dependencies, with a silent logger.
 *
 * @param deps - Route dependencies.
 * @returns The Fastify app (not listening).
 */
export function createTestApp(deps: RouteDeps): FastifyInstance {
  return createServer({ logger: pino({ level: 'silent' }), deps });
}

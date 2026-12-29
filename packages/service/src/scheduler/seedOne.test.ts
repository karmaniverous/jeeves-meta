/**
 * Test for the tick's auto-seed step: a pass that fails is logged, not
 * thrown.
 *
 * @module scheduler/seedOne.test
 */

import { expect, it } from 'vitest';

import { makeFailingTestWatcher } from '../routes/__testUtils.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { seedOne } from './seedOne.js';

it(
  'logs a failed pass at warn and names nothing',
  {
    meta: {
      harm: 'outage',
      catches: 'A seed pass that fails crashes the service.',
    },
  },
  async () => {
    const logger = makeTestLogger();
    const autoSeed = [{ match: '**/*' }];
    expect(
      await seedOne({ autoSeed }, makeFailingTestWatcher(), logger),
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  },
);

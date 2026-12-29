/**
 * Test for what the update request refuses.
 *
 * @module catalog/requests.test
 */

import { expect, it } from 'vitest';

import { updateBodySchema } from './requests.js';

it(
  'refuses an update of a field that it does not know',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A misspelt setting in an update is dropped, and the reply still says that it worked.',
    },
  },
  () => {
    expect(updateBodySchema.safeParse({ _emphasys: 2 }).success).toBe(false);
  },
);

/**
 * @module wireRecordConfig.test
 * The wire recorder runs against the other packages' source, as the tests do.
 */

import { describe, expect, it } from 'vitest';

import base from '../../../vitest.config.js';
import recordConfig from '../../../vitest.wire-record.config.js';

describe('vitest.wire-record.config', () => {
  it('keeps the aliases to the other packages’ source, and runs only the recorder', async () => {
    const { resolve } = await base;
    expect(resolve?.alias).toHaveProperty(['@karmaniverous/jeeves-meta-core']);
    expect(recordConfig).toMatchObject({
      resolve,
      test: { include: ['src/test/wire/wireRecord.record.ts'] },
    });
  });
});

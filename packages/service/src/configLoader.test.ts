/**
 * Tests for loading the config file: a broken file's error names the file
 * and never quotes its text, which may hold a secret.
 *
 * @module configLoader.test
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadServiceConfig } from './configLoader.js';

describe('loadServiceConfig', () => {
  let dir: string;
  let configPath: string;

  /** The error that loading `text` as the config file throws. */
  const failure = (text: string): Error => {
    writeFileSync(configPath, text);
    try {
      loadServiceConfig(configPath);
    } catch (err) {
      return err as Error;
    }
    throw new Error('loaded');
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'jeeves-meta-config-'));
    configPath = join(dir, 'config.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(
    'never quotes a broken file, which may hold a secret',
    {
      meta: {
        harm: 'secrets',
        catches:
          'The error for a broken config file quotes the text around the fault, which can be a key.',
      },
    },
    () => {
      const err = failure('{"gatewayApiKey": hunter2}');
      expect(err.message).toBe(`Config file ${configPath} is not valid JSON`);
      expect(err.cause).toBeUndefined();
    },
  );
});

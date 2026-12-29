/**
 * Tests for aborting a sequence (Decisions 243, 256, 273(e)): an abort
 * between phases stops the sequence, and one during a phase reaches its
 * session.
 *
 * @module orchestrator/runSequence.abort.test
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SpawnAbortedError } from '../executor/SpawnAbortedError.js';
import type { MetaJson } from '../schema/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

let f: SequenceFixture;
let controller: AbortController;

const owingBuilder: MetaJson = {
  _builder: 'brief',
  _content: 'content',
  _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
};

beforeEach(() => {
  f = makeSequenceFixture();
  controller = new AbortController();
});

afterEach(() => {
  f.cleanup();
});

describe('an abort', () => {
  it(
    'between phases stops the sequence and marks nothing failed',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'An abort that lands between two phases is ignored, and the next phase runs.',
      },
    },
    async () => {
      f.write(owingBuilder);
      f.spawn.mockImplementationOnce(() => {
        // The operator aborts as the builder finishes.
        controller.abort();
        return Promise.resolve({ output: '{"_content":"built"}' });
      });
      const result = await f.run('scheduled', { signal: controller.signal });
      expect(f.spawned()).toEqual(['BUILDER']);
      expect(result.error).toBeUndefined();
      const meta = f.stored();
      expect(meta._error).toBeUndefined();
      expect(meta._phaseState).toEqual({
        architect: 'fresh',
        builder: 'fresh',
        critic: 'pending',
      });
      expect(f.logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ path: f.metaPath }),
        'Sequence aborted before its next phase',
      );
    },
  );

  it(
    'during a phase records it failed with ABORT, and passes the signal to the spawn',
    {
      meta: {
        harm: 'unwanted-run',
        catches: 'An abort never reaches the running session.',
      },
    },
    async () => {
      f.write(owingBuilder);
      f.spawn.mockRejectedValueOnce(new SpawnAbortedError());
      const result = await f.run('scheduled', { signal: controller.signal });
      expect(f.spawn.mock.calls[0][1]?.signal).toBe(controller.signal);
      expect(result.error).toEqual({
        step: 'builder',
        code: 'ABORT',
        message: 'Aborted by operator',
      });
      expect(f.stored()._error?.code).toBe('ABORT');
      expect(f.stored()._phaseState?.builder).toBe('failed');
    },
  );
});

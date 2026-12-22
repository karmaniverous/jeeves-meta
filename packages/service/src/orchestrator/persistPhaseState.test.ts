/**
 * Tests for `persistPhaseState` (0.21.0 Dev Plan task 38; Decisions 242,
 * 251(g)): the write merges onto `meta.json` as read at write time, so a
 * `PATCH` made mid-phase survives, and it logs the #212 diagnostics.
 *
 * @module orchestrator/persistPhaseState.test
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MinimalLogger } from '../logger/index.js';
import type { MetaJson, PhaseState } from '../schema/index.js';
import {
  type FinalizeBase,
  handlePhaseFailure,
  persistPhaseState,
} from './phaseCommon.js';

const fresh: PhaseState = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
};

let metaPath: string;
let logger: MinimalLogger;

const stored = (): MetaJson =>
  JSON.parse(readFileSync(join(metaPath, 'meta.json'), 'utf8')) as MetaJson;
const store = (meta: MetaJson | string) => {
  writeFileSync(
    join(metaPath, 'meta.json'),
    typeof meta === 'string' ? meta : JSON.stringify(meta),
  );
};

function base(current: MetaJson): FinalizeBase {
  return {
    metaPath,
    current,
    config: {} as FinalizeBase['config'],
    structureHash: 'S',
    caller: 'builder',
    logger,
  };
}

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'persist-'));
  metaPath = join(dir, '.meta');
  mkdirSync(metaPath);
  logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
});

afterEach(() => {
  rmSync(join(metaPath, '..'), { recursive: true, force: true });
});

describe('persistPhaseState', () => {
  it('merges onto meta.json as read at write time (Decision 242)', async () => {
    const read: MetaJson = { _id: 'id', _steer: 'old', _content: 'a' };
    // A PATCH lands while the phase runs.
    store({ ...read, _steer: 'patched', _depth: 2 });
    const written = await persistPhaseState(base(read), fresh, {
      _content: 'b',
      _error: undefined,
    });
    expect(stored()).toEqual(written);
    expect(written).toEqual({
      _id: 'id',
      _steer: 'patched',
      _depth: 2,
      _content: 'b',
      _phaseState: fresh,
      _structureHash: 'S',
    });
    // The staged copy matches.
    expect(JSON.parse(readFileSync(join(metaPath, '.lock'), 'utf8'))).toEqual(
      written,
    );
  });

  it('removes a key an update sets to undefined, even one added meanwhile', async () => {
    store({ _id: 'id', _error: { step: 'builder', code: 'X', message: 'm' } });
    const written = await persistPhaseState(base({ _id: 'id' }), fresh, {
      _error: undefined,
    });
    expect(written).not.toHaveProperty('_error');
  });

  it("falls back to the caller's copy when meta.json cannot be read", async () => {
    store('{ nope');
    const written = await persistPhaseState(base({ _steer: 's' }), fresh, {});
    expect(written._steer).toBe('s');
    expect(written._id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([null, '', undefined])(
    'gives a meta whose _id is %j a new one',
    async (_id) => {
      store({ _id } as MetaJson);
      const written = await persistPhaseState(base({}), fresh, {});
      expect(written._id).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it('logs the #212 diagnostics at debug when nothing changed on disk', async () => {
    const read: MetaJson = { _id: 'id', _generatedAt: 'T1', _content: 'a' };
    store(read);
    await persistPhaseState(base(read), fresh, {
      _content: 'b',
      _generatedAt: 'T2',
    });
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      {
        caller: 'builder',
        path: metaPath,
        generatedAtOnDisk: 'T1',
        generatedAtInMemory: 'T1',
        generatedAtWritten: 'T2',
        contentChanged: true,
      },
      'persistPhaseState',
    );
  });

  it('logs at info when meta.json changed since the caller read it', async () => {
    store({ _id: 'id', _generatedAt: 'T9', _content: 'a' });
    await persistPhaseState(
      base({ _id: 'id', _generatedAt: 'T1', _content: 'a' }),
      fresh,
      {},
    );
    expect(logger.debug).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        generatedAtOnDisk: 'T9',
        generatedAtInMemory: 'T1',
        generatedAtWritten: 'T9',
        contentChanged: false,
      }),
      'persistPhaseState',
    );
  });

  it('reports absent times as null', async () => {
    await persistPhaseState(base({}), fresh, {});
    expect(logger.debug).toHaveBeenCalledWith(
      expect.objectContaining({
        generatedAtOnDisk: null,
        generatedAtInMemory: null,
        generatedAtWritten: null,
      }),
      'persistPhaseState',
    );
  });

  it("labels a phase failure's write with its caller", async () => {
    await handlePhaseFailure(
      'builder',
      new Error('boom'),
      {} as never,
      fresh,
      base({}),
    );
    expect(logger.debug).toHaveBeenCalledWith(
      expect.objectContaining({ caller: 'builder:failure' }),
      'persistPhaseState',
    );
    expect(stored()._error?.message).toBe('boom');
  });
});

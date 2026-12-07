/**
 * The builder parse-failure diagnostic, through the real executor and a
 * fake gateway (0.21.0 Dev Plan task 45; #213; Decisions 285, 292(b)).
 *
 * @module orchestrator/builderDiagnostic.gateway.test
 */

import type * as Jeeves from '@karmaniverous/jeeves';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import type { MetaExecutor } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import {
  assistant,
  type FakeMessage,
  nestedCall,
  toolCall,
  wrappedToolCall,
} from '../test/fakeGateway.js';
import { makePhaseHarness, type PhaseHarness } from '../test/phaseHarness.js';
import {
  logBuilderParseFailure,
  OUTPUT_HEAD_CHARS,
} from './builderDiagnostic.js';

type LogFn = MinimalLogger['warn'];

let h: PhaseHarness;
let logger: MinimalLogger & { warn: Mock<LogFn> };

/** Run the builder once with a non-JSON output and the given history. */
async function failParse(output: string, history: FakeMessage[]) {
  h.write({
    _builder: 'brief',
    _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
  });
  await h.run(
    { output, session: () => ({ status: 'done' }), history: () => history },
    undefined,
    logger,
  );
  const call = logger.warn.mock.calls.find(
    (c) => c[1] === 'Builder output failed to parse',
  );
  return call?.[0];
}

beforeEach(() => {
  h = makePhaseHarness();
  logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn<LogFn>(),
    error: vi.fn(),
  };
});

afterEach(() => {
  h.cleanup();
});

describe('a builder output that fails to parse', () => {
  it('logs the head of the output and a wrapped spawn and a direct yield', async () => {
    const output = 'I delegated this. ' + 'x'.repeat(1000);
    const logged = await failParse(output, [
      assistant(wrappedToolCall('sessions_spawn')),
      nestedCall('sessions_spawn'),
      assistant(toolCall('sessions_yield')),
      { role: 'assistant', content: [{ type: 'text', text: 'resumed' }] },
    ]);
    expect(logged).toEqual({
      path: h.owner,
      outputChars: output.length,
      outputHead: output.slice(0, OUTPUT_HEAD_CHARS),
      sessionsSpawn: true,
      sessionsYield: true,
    });
    // The build still fails as before.
    expect(h.stored()._error?.message).toContain('not valid JSON');
  });

  it('reports neither tool when the session called neither', async () => {
    const logged = await failParse('plain text', [
      assistant(toolCall('write')),
    ]);
    expect(logged).toMatchObject({
      outputHead: 'plain text',
      sessionsSpawn: false,
      sessionsYield: false,
    });
  });

  it('tells a yield from a spawn', async () => {
    const logged = await failParse('text', [
      assistant(toolCall('sessions_yield')),
    ]);
    expect(logged).toMatchObject({ sessionsSpawn: false, sessionsYield: true });
  });

  it('logs nothing for a build that parses', async () => {
    const logged = await failParse('{"_content":"ok"}', []);
    expect(logged).toBeUndefined();
  });
});

describe('logBuilderParseFailure without the history', () => {
  const spawn = vi.fn<MetaExecutor['spawn']>();

  it.each<[string, MetaExecutor, string | undefined]>([
    ['an executor without sessionToolCalls', { spawn }, 'key'],
    ['no session key', { spawn, sessionToolCalls: vi.fn() }, undefined],
    [
      'a history read that fails',
      { spawn, sessionToolCalls: () => Promise.reject(new Error('down')) },
      'key',
    ],
  ])('logs the flags as unknown with %s', async (_name, executor, key) => {
    await logBuilderParseFailure(logger, '/p', 'raw', executor, key);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        outputHead: 'raw',
        sessionsSpawn: null,
        sessionsYield: null,
      }),
      'Builder output failed to parse',
    );
  });
});

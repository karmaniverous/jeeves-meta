/**
 * The `phaseEnd` template's `declined` and `reason` (0.21.0 Dev Plan task
 * 36; Decision 241).
 *
 * @module progress/declined.test
 */

import Handlebars from 'handlebars';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_TEMPLATE_STRINGS } from '../schema/config.js';
import { type ProgressEvent, renderProgressEvent } from './index.js';
import { compileTemplates } from './render.js';

const SERVER = 'http://127.0.0.1:1934';

const complete = (overrides: Partial<ProgressEvent> = {}): ProgressEvent => ({
  type: 'phase_complete',
  path: 'j:/domains/org',
  phase: 'builder',
  tokens: 1200,
  durationMs: 3000,
  ...overrides,
});

beforeEach(() => {
  // A refused link resolution leaves every link empty.
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response('', { status: 401 }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the default phaseEnd template', () => {
  const templates = compileTemplates(DEFAULT_TEMPLATE_STRINGS);

  it('prints a declined build with its reason', async () => {
    await expect(
      renderProgressEvent(
        complete({ declined: true, reason: 'nothing new' }),
        templates,
        SERVER,
      ),
    ).resolves.toBe(
      ':white_check_mark: Completed meta synthesis BUILDER phase (1,200 tokens / 3s): build declined (nothing new)',
    );
  });

  it('prints a decline without a reason without parentheses', async () => {
    await expect(
      renderProgressEvent(complete({ declined: true }), templates, SERVER),
    ).resolves.toBe(
      ':white_check_mark: Completed meta synthesis BUILDER phase (1,200 tokens / 3s): build declined',
    );
  });

  it('prints nothing of a decline otherwise', async () => {
    await expect(
      renderProgressEvent(complete(), templates, SERVER),
    ).resolves.toBe(
      ':white_check_mark: Completed meta synthesis BUILDER phase (1,200 tokens / 3s)',
    );
  });
});

describe('a custom phaseEnd template', () => {
  it('receives declined as a boolean and reason empty unless declined', async () => {
    const seen: unknown[] = [];
    Handlebars.registerHelper(
      'capture',
      (declined: unknown, reason: unknown) => {
        seen.push([declined, reason]);
        return '';
      },
    );
    const templates = compileTemplates({
      phaseEnd: '{{capture declined reason}}',
    });
    await renderProgressEvent(complete(), templates, SERVER);
    await renderProgressEvent(
      complete({ declined: false, reason: 'stray' }),
      templates,
      SERVER,
    );
    await renderProgressEvent(complete({ declined: true }), templates, SERVER);
    Handlebars.unregisterHelper('capture');
    expect(seen).toEqual([
      [false, ''],
      [false, ''],
      [true, ''],
    ]);
  });
});

/**
 * Tests for `/status` during a sequence (0.21.0 Dev Plan task 42;
 * Decision 256): `synthesizing` for the whole sequence, its checks and the
 * gaps between phases included.
 *
 * @module routes/statusSequence.test
 */

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { SynthesisQueue } from '../queue/index.js';
import { createTestApp, makeTestDeps, makeTestLogger } from './__testUtils.js';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
});

async function serviceState(queue: SynthesisQueue): Promise<string> {
  app = createTestApp(makeTestDeps({ queue }));
  await app.ready();
  const res = await app.inject({ method: 'GET', url: '/status' });
  await app.close();
  app = undefined;
  return res.json<{ health: { serviceState: string } }>().health.serviceState;
}

describe('/status during a sequence', () => {
  it('is synthesizing while a sequence holds a meta, before its first phase', async () => {
    const queue = new SynthesisQueue(makeTestLogger());
    queue.guard.enter('/a/.meta');
    expect(await serviceState(queue)).toBe('synthesizing');
  });

  it('is synthesizing between phases, and idle once the sequence ends', async () => {
    const queue = new SynthesisQueue(makeTestLogger());
    queue.guard.enter('/a/.meta');
    queue.setCurrentPhase('/a', 'builder');
    queue.setNextPhase('critic');
    expect(await serviceState(queue)).toBe('synthesizing');
    queue.clearCurrentPhase();
    queue.guard.leave('/a');
    expect(await serviceState(queue)).toBe('idle');
  });
});

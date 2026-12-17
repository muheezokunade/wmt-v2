import { describe, expect, it } from 'vitest';
import sink from './index';

const call = (method: string, path: string) =>
  sink.fetch(new Request(`https://wmt-push-sink-staging.example.workers.dev${path}`, { method, body: method === 'POST' ? 'x' : undefined }));

describe('F-02 drill: the fake push service', () => {
  it('F-02 drill: accepts a push to a drill device with 201, like a real push service', async () => {
    expect((await call('POST', '/drill/1b2c')).status).toBe(201);
  });
  it('F-02 drill: answers its health check', async () => {
    expect((await call('GET', '/v1/health')).status).toBe(200);
  });
  it('F-02 drill: refuses anything else with 404, so a stray push is never counted as sent', async () => {
    expect((await call('POST', '/')).status).toBe(404);
    expect((await call('GET', '/drill/1b2c')).status).toBe(404);
  });
});

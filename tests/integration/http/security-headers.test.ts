import { afterEach, describe, expect, it } from 'vitest';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

describe('API response security headers', () => {
  it('marks a guest-scoped read as private and non-cacheable', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['vary']).toContain('cookie');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('keeps the headers on a rejected request', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/messages',
    });

    expect(response.statusCode).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['vary']).toContain('cookie');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('leaves the public liveness route cache-neutral', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBeUndefined();
  });

  it('bounds the request receive phase without capping a legitimate chat turn', async () => {
    httpApp = await createTestHttpApp();

    // `requestTimeout` bounds how long a client may take to send a request; it
    // does not limit handler duration. `server.timeout` is the socket inactivity
    // timer that Fastify wires to `connectionTimeout`, and it fires even while a
    // slow handler is still working, so it must stay disabled or a long chat
    // turn would be cut off mid-flight.
    expect(httpApp.app.server.requestTimeout).toBe(120_000);
    expect(httpApp.app.server.timeout).toBe(0);

    // Idle keep-alive sockets are still bounded.
    expect(httpApp.app.server.keepAliveTimeout).toBeGreaterThan(0);
  });
});

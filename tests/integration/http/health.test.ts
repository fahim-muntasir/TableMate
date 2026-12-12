import { healthDataSchema, successEnvelopeSchema } from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

describe('GET /health', () => {
  it('returns the success envelope with the service identity', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(
      successEnvelopeSchema(healthDataSchema).parse(response.json()),
    ).toEqual({
      ok: true,
      data: { status: 'ok', service: 'tablemate-api' },
    });
  });

  it('does not expose a database or model dependency', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({ method: 'GET', url: '/health' });

    expect(response.body).not.toContain('database');
    expect(response.body).not.toContain('gemini');
  });
});

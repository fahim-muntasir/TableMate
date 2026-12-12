import { apiErrorEnvelopeSchema } from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { DomainError } from '../../../src/domain/errors.js';
import type { MenuService } from '../../../src/services/menu.service.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function failingMenuService(error: Error): MenuService {
  return {
    listMenu() {
      throw error;
    },
    getMenuItem() {
      throw error;
    },
    getMenuItems() {
      return [];
    },
  };
}

describe('HTTP error envelope', () => {
  it('returns a strict not-found envelope for an unknown route', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/unknown',
    });

    expect(response.statusCode).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toEqual({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.',
        retryable: false,
      },
    });
    expect(response.json()).not.toHaveProperty('data');
  });

  it('returns the not-found envelope for an unsupported method', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({ method: 'POST', url: '/health' });

    expect(response.statusCode).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('maps an unexpected failure to a safe internal error', async () => {
    httpApp = await createTestHttpApp({
      menuService: failingMenuService(
        new Error('provider payload with sk-secret-key'),
      ),
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
    });

    expect(response.statusCode).toBe(500);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
        retryable: true,
      },
    });
  });

  it('keeps unexpected error text out of the response and logs', async () => {
    httpApp = await createTestHttpApp({
      menuService: failingMenuService(
        new Error('sk-secret-key SELECT * FROM customers'),
      ),
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
    });

    expect(response.body).not.toContain('sk-secret-key');
    expect(response.body).not.toContain('SELECT');

    const logs = httpApp.logs.join('\n');
    expect(logs).toContain('http.request_error');
    expect(logs).not.toContain('sk-secret-key');
    expect(logs).not.toContain('SELECT');
  });

  it('treats a domain error outside the HTTP mapping as internal', async () => {
    httpApp = await createTestHttpApp({
      menuService: failingMenuService(new DomainError('CART_EMPTY')),
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
    });

    expect(response.statusCode).toBe(500);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL_ERROR' },
    });
  });
});

import {
  apiErrorEnvelopeSchema,
  menuItemDtoSchema,
  menuListDataSchema,
  successEnvelopeSchema,
  type MenuItemDto,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTestHttpApp,
  type TestHttpApp,
} from '../../helpers/http-app.js';
import { createMenuService } from '../../../src/services/menu.service.js';

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

async function listMenu(): Promise<readonly MenuItemDto[]> {
  httpApp = await createTestHttpApp();
  const response = await httpApp.app.inject({ method: 'GET', url: '/api/v1/menu' });

  expect(response.statusCode).toBe(200);
  return successEnvelopeSchema(menuListDataSchema).parse(response.json()).data.items;
}

describe('GET /api/v1/menu', () => {
  it('returns the same available items as the menu service', async () => {
    const items = await listMenu();
    const expected = createMenuService().listMenu();

    expect(items.map((item) => item.id)).toEqual(
      expected.items.map((item) => item.id),
    );
  });

  it('hides unavailable items but keeps the count consistent', async () => {
    const items = await listMenu();

    expect(items.map((item) => item.id)).not.toContain('mutton_kacchi');
    expect(items.every((item) => item.isAvailable)).toBe(true);
  });

  it('never exposes stock quantities', async () => {
    const items = await listMenu();

    for (const item of items) {
      expect(item).not.toHaveProperty('stockQuantity');
    }
  });

  it('reports an accurate count and no truncation for the full menu', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({ method: 'GET', url: '/api/v1/menu' });
    const body = successEnvelopeSchema(menuListDataSchema).parse(response.json());

    expect(body.data.count).toBe(body.data.items.length);
    expect(body.data.truncated).toBe(false);
  });
});

describe('GET /api/v1/menu/:itemId', () => {
  it('returns one menu item by id', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu/beguni',
    });

    expect(response.statusCode).toBe(200);
    expect(successEnvelopeSchema(menuItemDtoSchema).parse(response.json())).toEqual({
      ok: true,
      data: expect.objectContaining({
        id: 'beguni',
        category: 'starters',
        priceCents: 18_000,
        currency: 'BDT',
      }),
    });
    expect(response.json().data).not.toHaveProperty('stockQuantity');
  });

  it('returns unavailable items with their availability flag', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu/mutton_kacchi',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ok: true,
      data: { id: 'mutton_kacchi', isAvailable: false },
    });
  });

  it('rejects a malformed item id with a safe validation error', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu/Not_A_Slug',
    });

    expect(response.statusCode).toBe(400);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Some of the request details were not valid.',
        retryable: false,
      },
    });
  });

  it('returns not found for an unknown item id', async () => {
    httpApp = await createTestHttpApp();

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu/missing_item',
    });

    expect(response.statusCode).toBe(404);
    expect(apiErrorEnvelopeSchema.parse(response.json())).toMatchObject({
      ok: false,
      error: { code: 'MENU_ITEM_NOT_FOUND', retryable: false },
    });
  });
});

describe('menu independence from restaurant data', () => {
  it('serves the menu without loading a restaurant profile', async () => {
    httpApp = await createTestHttpApp({
      restaurantReader: {
        async getProfile() {
          throw new Error('the menu must not load a restaurant profile');
        },
      },
    });

    const response = await httpApp.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
    });

    expect(response.statusCode).toBe(200);
  });
});

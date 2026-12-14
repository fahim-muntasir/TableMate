import { describe, expect, it } from 'vitest';
import type { Order } from '../../../src/domain/types.js';
import { toOrderData } from '../../../src/http/order-routes.js';

const CREATED_AT = '2026-12-14T00:00:00.000Z';
const UPDATED_AT = '2026-12-14T00:01:00.000Z';
const EXPIRES_AT = '2026-12-14T00:11:00.000Z';

const ORDER_ID = 'ord_00000000-0000-4000-8000-000000000001';
const SESSION_ID = 'session_00000000-0000-4000-8000-000000000001';

function baseOrder(): Order {
  return {
    orderId: ORDER_ID,
    sessionId: SESSION_ID,
    status: 'PENDING_CONFIRMATION',
    lines: [
      {
        menuItemId: 'vegetable_samosa',
        name: 'Vegetable Samosa',
        quantity: 2,
        unitPriceCents: 15_000,
        lineTotalCents: 30_000,
      },
    ],
    itemCount: 2,
    subtotalCents: 30_000,
    totalCents: 30_000,
    currency: 'BDT',
    cartFingerprint: 'vegetable_samosa:2',
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    expiresAt: EXPIRES_AT,
  };
}

describe('order DTO projection', () => {
  it('maps the public snapshot fields and omits internal identifiers', () => {
    const data = toOrderData(baseOrder());

    expect(data).toEqual({
      orderId: ORDER_ID,
      status: 'PENDING_CONFIRMATION',
      lines: [
        {
          menuItemId: 'vegetable_samosa',
          name: 'Vegetable Samosa',
          quantity: 2,
          unitPriceCents: 15_000,
          lineTotalCents: 30_000,
        },
      ],
      itemCount: 2,
      subtotalCents: 30_000,
      totalCents: 30_000,
      currency: 'BDT',
      createdAt: CREATED_AT,
      updatedAt: UPDATED_AT,
      expiresAt: EXPIRES_AT,
      confirmedAt: null,
      cancelledAt: null,
    });

    expect(data).not.toHaveProperty('sessionId');
    expect(data).not.toHaveProperty('cartFingerprint');
    expect(data).not.toHaveProperty('confirmationId');
    expect(JSON.stringify(data)).not.toContain(SESSION_ID);
    expect(JSON.stringify(data)).not.toContain('vegetable_samosa:2');
  });

  it('maps absent optional timestamps to null', () => {
    const draft = toOrderData({
      ...baseOrder(),
      status: 'DRAFT',
      expiresAt: undefined,
    });

    expect(draft).toMatchObject({
      status: 'DRAFT',
      expiresAt: null,
      confirmedAt: null,
      cancelledAt: null,
    });
  });

  it('preserves confirmation and cancellation timestamps', () => {
    const confirmedAt = '2026-12-14T00:02:00.000Z';
    const cancelledAt = '2026-12-14T00:03:00.000Z';

    expect(
      toOrderData({
        ...baseOrder(),
        status: 'CONFIRMED',
        confirmedAt,
      }),
    ).toMatchObject({ status: 'CONFIRMED', confirmedAt });

    expect(
      toOrderData({
        ...baseOrder(),
        status: 'CANCELLED',
        cancelledAt,
      }),
    ).toMatchObject({ status: 'CANCELLED', cancelledAt });
  });

  it('rejects an invalid internal snapshot instead of returning it', () => {
    expect(() =>
      toOrderData({
        ...baseOrder(),
        expiresAt: undefined,
      }),
    ).toThrow();
  });
});

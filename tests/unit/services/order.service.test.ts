import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../src/domain/errors.js';
import { MENU_ITEMS } from '../../../src/data/menu.js';
import type { MenuItem } from '../../../src/domain/types.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import {
  createOrderService,
  DEFAULT_PENDING_ORDER_TTL_MS,
} from '../../../src/services/order.service.js';

const SESSION_A = 'session_00000000-0000-4000-8000-000000000001';
const SESSION_B = 'session_00000000-0000-4000-8000-000000000002';
const EPOCH = new Date('2026-11-23T00:00:00.000Z');

function createHarness() {
  let milliseconds = EPOCH.getTime();
  let nextId = 1;
  const menu = MENU_ITEMS.map((item) => ({
    ...item,
    ingredients: [...item.ingredients],
    dietaryTags: [...item.dietaryTags],
    allergens: [...item.allergens],
    preferenceTags: [...item.preferenceTags],
  })) as MenuItem[];
  const menuService = createMenuService(menu);
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
    now: () => new Date(milliseconds),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
    now: () => new Date(milliseconds),
  });
  return {
    menu,
    menuService,
    cartService,
    orderService,
    approvalService,
    advance(ms: number) { milliseconds += ms; },
  };
}

function approve(approvalService: ReturnType<typeof createOrderApprovalService>, orderId: string): string {
  const result = approvalService.recordCustomerResponse(SESSION_A, 'yes');
  if (result.kind !== 'approved' || result.orderId !== orderId) {
    throw new Error('Expected an application-issued approval grant.');
  }
  return result.confirmationId;
}

function expectDomainError(operation: () => unknown, code: string): void {
  try {
    operation();
    throw new Error(`Expected ${code} to be thrown.`);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code });
  }
}

describe('OrderService', () => {
  it('creates a unique DRAFT snapshot from the cart using backend menu facts', () => {
    const { cartService, orderService, menuService } = createHarness();
    const item = menuService.getMenuItem('chicken_shashlik');
    cartService.addItem(SESSION_A, item.id, 2);

    const first = orderService.createOrderDraft(SESSION_A);
    const second = orderService.createOrderDraft(SESSION_A);

    expect(first.orderId).not.toBe(second.orderId);
    expect(first).toMatchObject({
      status: 'DRAFT',
      sessionId: SESSION_A,
      itemCount: 2,
      subtotalCents: item.priceCents * 2,
      totalCents: item.priceCents * 2,
      lines: [{ menuItemId: item.id, name: item.name, quantity: 2, unitPriceCents: item.priceCents }],
    });
  });

  it('rejects empty carts and malformed sessions', () => {
    const { orderService } = createHarness();
    expectDomainError(() => orderService.createOrderDraft(SESSION_A), 'CART_EMPTY');
    expectDomainError(() => orderService.createOrderDraft('bad-session'), 'VALIDATION_ERROR');
  });

  it('returns a copy and scopes order retrieval to its originating session', () => {
    const { cartService, orderService } = createHarness();
    cartService.addItem(SESSION_A, 'vegetable_samosa', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    const fetched = orderService.getOrder(SESSION_A, order.orderId);
    (fetched.lines[0] as { name: string }).name = 'changed by caller';

    expect(orderService.getOrder(SESSION_A, order.orderId).lines[0]?.name).toBe('Vegetable Samosa');
    expectDomainError(() => orderService.getOrder(SESSION_B, order.orderId), 'ORDER_NOT_FOUND');
    expectDomainError(() => orderService.getOrder(SESSION_A, 'ord_bad'), 'VALIDATION_ERROR');
  });

  it('validates current availability and transitions a draft to pending confirmation', () => {
    const { cartService, orderService, menu } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    const menuItem = menu.find((item) => item.id === 'chicken_shashlik');
    if (menuItem === undefined) throw new Error('fixture missing');
    menuItem.isAvailable = false;
    menuItem.stockQuantity = 0;

    expectDomainError(() => orderService.validateOrder(SESSION_A, order.orderId), 'ITEM_UNAVAILABLE');
    menuItem.isAvailable = true;
    menuItem.stockQuantity = 5;
    const pending = orderService.validateOrder(SESSION_A, order.orderId);

    expect(pending.status).toBe('PENDING_CONFIRMATION');
    expect(pending.expiresAt).toBe(new Date(EPOCH.getTime() + DEFAULT_PENDING_ORDER_TTL_MS).toISOString());
    expect(orderService.getOrder(SESSION_A, order.orderId).status).toBe('PENDING_CONFIRMATION');
  });

  it('confirms once and clears only the originating cart after success', () => {
    const { cartService, orderService, approvalService } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    cartService.addItem(SESSION_B, 'vegetable_samosa', 2);
    const order = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, order.orderId);

    const grantId = approve(approvalService, order.orderId);
    const confirmed = orderService.confirmOrder(SESSION_A, order.orderId, grantId);
    expect(confirmed.status).toBe('CONFIRMED');
    expect(confirmed.confirmedAt).toBe(EPOCH.toISOString());
    expect(cartService.getCart(SESSION_A).lines).toEqual([]);
    expect(cartService.getCart(SESSION_B).itemCount).toBe(2);
    expectDomainError(() => orderService.confirmOrder(SESSION_A, order.orderId, grantId), 'ORDER_ALREADY_CONFIRMED');
    expectDomainError(() => orderService.cancelOrder(SESSION_A, order.orderId), 'ORDER_INVALID_STATE');
  });

  it('rejects expired confirmation at the expiry boundary without clearing the cart', () => {
    const { cartService, orderService, approvalService, advance } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, order.orderId);
    const grantId = approve(approvalService, order.orderId);
    advance(DEFAULT_PENDING_ORDER_TTL_MS);

    expectDomainError(() => orderService.confirmOrder(SESSION_A, order.orderId, grantId), 'ORDER_EXPIRED');
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
    expect(orderService.getOrder(SESSION_A, order.orderId).status).toBe('PENDING_CONFIRMATION');
  });

  it('cancels a pending order and rejects later confirmation without clearing the cart', () => {
    const { cartService, orderService } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, order.orderId);

    expect(orderService.cancelOrder(SESSION_A, order.orderId).status).toBe('CANCELLED');
    expectDomainError(() => orderService.confirmOrder(SESSION_A, order.orderId), 'ORDER_CANCELLED');
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
  });

  it('rejects changes in the cart and stock after the snapshot', () => {
    const { cartService, orderService } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    cartService.addItem(SESSION_A, 'vegetable_samosa', 1);
    expectDomainError(() => orderService.validateOrder(SESSION_A, order.orderId), 'ORDER_STALE');
  });

  it('rejects confirmation before validation and cancellation outside pending state', () => {
    const { cartService, orderService } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    expectDomainError(() => orderService.confirmOrder(SESSION_A, order.orderId), 'ORDER_INVALID_STATE');
    expectDomainError(() => orderService.cancelOrder(SESSION_A, order.orderId), 'ORDER_INVALID_STATE');
  });

  it('rejects a pending confirmation without an application-issued grant', () => {
    const { cartService, orderService } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const order = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, order.orderId);

    expectDomainError(() => orderService.confirmOrder(SESSION_A, order.orderId), 'CONFIRMATION_REQUIRED');
    expect(orderService.getOrder(SESSION_A, order.orderId).status).toBe('PENDING_CONFIRMATION');
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
  });

  it('validates the configured pending-order lifetime', () => {
    const { cartService, menuService } = createHarness();
    const approvalService = createOrderApprovalService();
    expect(() => createOrderService({ cartService, menuService, approvalService, pendingTtlMs: 0 })).toThrow(RangeError);
  });
});

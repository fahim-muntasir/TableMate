import { describe, expect, it } from 'vitest';
import { MENU_ITEMS } from '../../src/data/menu.js';
import { DomainError } from '../../src/domain/errors.js';
import type { MenuItem } from '../../src/domain/types.js';
import { createCartService } from '../../src/services/cart.service.js';
import { createMenuService } from '../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../src/services/order.service.js';

const SESSION = 'session_00000000-0000-4000-8000-000000000001';
const EPOCH = new Date('2026-11-24T00:00:00.000Z');

function createHarness() {
  let nextId = 1;
  const nextUuid = (): string =>
    `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`;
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
    createId: nextUuid,
    now: () => new Date(EPOCH),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: nextUuid,
    now: () => new Date(EPOCH),
  });
  const workflow = createOrderApprovalWorkflow({ orderService, approvalService });

  return { cartService, orderService, approvalService, workflow };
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

describe('cart and draft invalidation integration', () => {
  it('marks a draft stale when an item is added after the snapshot', () => {
    const { cartService, orderService, approvalService } = createHarness();
    cartService.addItem(SESSION, 'vegetable_samosa', 1);
    const draft = orderService.createOrderDraft(SESSION);

    cartService.addItem(SESSION, 'palak_paneer', 1);

    expectDomainError(
      () => orderService.validateOrder(SESSION, draft.orderId),
      'ORDER_STALE',
    );
    expect(orderService.getOrder(SESSION, draft.orderId).status).toBe('DRAFT');
    expect(approvalService.getPending(SESSION)).toBeUndefined();
    expect(cartService.getCart(SESSION).itemCount).toBe(2);
  });

  it('marks a draft stale when a quantity changes after the snapshot', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION, 'vegetable_samosa', 1);
    const draft = orderService.createOrderDraft(SESSION);
    orderService.validateOrder(SESSION, draft.orderId);

    cartService.updateQuantity(SESSION, 'vegetable_samosa', 3);

    const outcome = workflow.submitCustomerResponse(SESSION, 'yes');
    expect(outcome).toMatchObject({ kind: 'failed', code: 'ORDER_STALE' });
    expect(cartService.getCart(SESSION).lines[0]?.quantity).toBe(3);
    expect(orderService.getOrder(SESSION, draft.orderId).status).toBe(
      'CANCELLED',
    );
  });

  it('marks a draft stale when an item is removed after the snapshot', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION, 'vegetable_samosa', 1);
    cartService.addItem(SESSION, 'palak_paneer', 1);
    const draft = orderService.createOrderDraft(SESSION);
    orderService.validateOrder(SESSION, draft.orderId);

    cartService.removeItem(SESSION, 'palak_paneer');

    const outcome = workflow.submitCustomerResponse(SESSION, 'yes');
    expect(outcome).toMatchObject({ kind: 'failed', code: 'ORDER_STALE' });
    expect(cartService.getCart(SESSION).lines.map((line) => line.menuItemId)).toEqual([
      'vegetable_samosa',
    ]);
    expect(orderService.getOrder(SESSION, draft.orderId).status).toBe(
      'CANCELLED',
    );
  });

  it('keeps a draft valid when a cart mutation fails atomically', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION, 'vegetable_samosa', 1);
    const draft = orderService.createOrderDraft(SESSION);

    expectDomainError(
      () => cartService.addItem(SESSION, 'vegetable_samosa', 0),
      'INVALID_QUANTITY',
    );
    expectDomainError(
      () => cartService.addItem(SESSION, 'imaginary_dish', 1),
      'MENU_ITEM_NOT_FOUND',
    );
    expect(cartService.getCart(SESSION).itemCount).toBe(1);

    const pending = orderService.validateOrder(SESSION, draft.orderId);
    expect(pending.status).toBe('PENDING_CONFIRMATION');

    const confirmation = workflow.submitCustomerResponse(SESSION, 'yes');
    expect(confirmation.kind).toBe('confirmed');
    expect(cartService.getCart(SESSION).lines).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { MENU_ITEMS } from '../../src/data/menu.js';
import { DomainError } from '../../src/domain/errors.js';
import type { MenuItem } from '../../src/domain/types.js';
import { createCartService } from '../../src/services/cart.service.js';
import { createMenuService } from '../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../src/services/order-approval-workflow.js';
import {
  createOrderService,
  DEFAULT_PENDING_ORDER_TTL_MS,
} from '../../src/services/order.service.js';

const SESSION_A = 'session_00000000-0000-4000-8000-000000000001';
const SESSION_B = 'session_00000000-0000-4000-8000-000000000002';
const EPOCH = new Date('2026-11-24T00:00:00.000Z');

function createHarness() {
  let milliseconds = EPOCH.getTime();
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
    now: () => new Date(milliseconds),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: nextUuid,
    now: () => new Date(milliseconds),
  });
  const workflow = createOrderApprovalWorkflow({ orderService, approvalService });

  return {
    menu,
    menuService,
    cartService,
    approvalService,
    orderService,
    workflow,
    advance(ms: number) {
      milliseconds += ms;
    },
  };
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

describe('order workflow integration', () => {
  it('completes draft, validation, approval, confirmation, and idempotent replay', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 2);
    cartService.addItem(SESSION_A, 'vegetable_samosa', 1);

    const draft = orderService.createOrderDraft(SESSION_A);
    expect(draft.status).toBe('DRAFT');
    expect(draft.itemCount).toBe(3);

    const pending = orderService.validateOrder(SESSION_A, draft.orderId);
    expect(pending.status).toBe('PENDING_CONFIRMATION');

    const confirmation = workflow.submitCustomerResponse(SESSION_A, 'yes');
    expect(confirmation.kind).toBe('confirmed');

    if (confirmation.kind !== 'confirmed') {
      throw new Error('Expected the workflow to confirm the order.');
    }

    expect(confirmation.order.orderId).toBe(draft.orderId);
    expect(confirmation.order.status).toBe('CONFIRMED');
    expect(confirmation.order.totalCents).toBe(draft.totalCents);
    expect(confirmation.order.totalCents).toBe(2 * 32_000 + 15_000);
    expect(cartService.getCart(SESSION_A).lines).toEqual([]);
    expect(workflow.getPendingOrder(SESSION_A)).toBeUndefined();

    const replay = workflow.submitCustomerResponse(SESSION_A, 'yes');
    expect(replay).toEqual({ kind: 'resolved', orderId: draft.orderId });
    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe('CONFIRMED');
    expectDomainError(
      () => orderService.confirmOrder(SESSION_A, draft.orderId),
      'ORDER_ALREADY_CONFIRMED',
    );
  });

  it('rejects confirmation without an application-issued grant and preserves state', () => {
    const { cartService, orderService } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const draft = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, draft.orderId);

    expectDomainError(
      () => orderService.confirmOrder(SESSION_A, draft.orderId),
      'CONFIRMATION_REQUIRED',
    );
    expectDomainError(
      () =>
        orderService.confirmOrder(
          SESSION_A,
          draft.orderId,
          'conf_00000000-0000-4000-8000-000000000099',
        ),
      'CONFIRMATION_REQUIRED',
    );

    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe(
      'PENDING_CONFIRMATION',
    );
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
  });

  it('rejects stale carts at validation without opening a pending order', () => {
    const { cartService, orderService, approvalService } = createHarness();
    cartService.addItem(SESSION_A, 'vegetable_samosa', 1);
    const draft = orderService.createOrderDraft(SESSION_A);
    cartService.addItem(SESSION_A, 'palak_paneer', 1);

    expectDomainError(
      () => orderService.validateOrder(SESSION_A, draft.orderId),
      'ORDER_STALE',
    );

    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe('DRAFT');
    expect(approvalService.getPending(SESSION_A)).toBeUndefined();
    expect(cartService.getCart(SESSION_A).itemCount).toBe(2);
  });

  it('rejects stale carts at confirmation and keeps the changed cart intact', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION_A, 'vegetable_samosa', 1);
    const draft = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, draft.orderId);
    cartService.addItem(SESSION_A, 'palak_paneer', 1);

    const outcome = workflow.submitCustomerResponse(SESSION_A, 'yes');

    expect(outcome).toMatchObject({ kind: 'failed', code: 'ORDER_STALE' });
    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe(
      'CANCELLED',
    );
    expect(cartService.getCart(SESSION_A).lines.map((line) => line.menuItemId)).toEqual([
      'vegetable_samosa',
      'palak_paneer',
    ]);
    expect(workflow.getPendingOrder(SESSION_A)).toBeUndefined();
  });

  it('expires pending orders exactly at the TTL boundary and preserves the cart', () => {
    const { cartService, orderService, workflow, advance } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const draft = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, draft.orderId);

    advance(DEFAULT_PENDING_ORDER_TTL_MS);

    const outcome = workflow.submitCustomerResponse(SESSION_A, 'yes');

    expect(outcome).toEqual({ kind: 'expired', orderId: draft.orderId });
    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe(
      'CANCELLED',
    );
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
    expect(workflow.getPendingOrder(SESSION_A)).toBeUndefined();
  });

  it('returns a stable expired result for repeated responses after expiry', () => {
    const { cartService, orderService, workflow, advance } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const draft = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, draft.orderId);
    advance(DEFAULT_PENDING_ORDER_TTL_MS);

    const first = workflow.submitCustomerResponse(SESSION_A, 'yes');
    const repeatedYes = workflow.submitCustomerResponse(SESSION_A, 'yes');
    const repeatedNo = workflow.submitCustomerResponse(SESSION_A, 'no');

    expect(first).toEqual({ kind: 'expired', orderId: draft.orderId });
    expect(repeatedYes).toEqual({ kind: 'expired', orderId: draft.orderId });
    expect(repeatedNo).toEqual({ kind: 'expired', orderId: draft.orderId });
    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe(
      'CANCELLED',
    );
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
    expect(workflow.getPendingOrder(SESSION_A)).toBeUndefined();
  });

  it('declines a pending order without clearing the cart', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION_A, 'vegetable_samosa', 2);
    const draft = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, draft.orderId);

    const outcome = workflow.submitCustomerResponse(SESSION_A, 'no');

    expect(outcome).toEqual({ kind: 'declined', orderId: draft.orderId });
    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe(
      'CANCELLED',
    );
    expect(cartService.getCart(SESSION_A).itemCount).toBe(2);
    expect(workflow.getPendingOrder(SESSION_A)).toBeUndefined();
  });

  it('isolates carts, orders, approvals, and confirmations across sessions', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 2);
    cartService.addItem(SESSION_B, 'palak_paneer', 1);

    const orderA = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, orderA.orderId);
    const orderB = orderService.createOrderDraft(SESSION_B);
    orderService.validateOrder(SESSION_B, orderB.orderId);

    expect(orderA.orderId).not.toBe(orderB.orderId);
    expectDomainError(
      () => orderService.getOrder(SESSION_B, orderA.orderId),
      'ORDER_NOT_FOUND',
    );
    expectDomainError(
      () =>
        orderService.confirmOrder(
          SESSION_B,
          orderA.orderId,
          'conf_00000000-0000-4000-8000-000000000099',
        ),
      'ORDER_NOT_FOUND',
    );
    expect(workflow.getPendingOrder(SESSION_B)?.orderId).toBe(orderB.orderId);

    const confirmationB = workflow.submitCustomerResponse(SESSION_B, 'yes');
    expect(confirmationB.kind).toBe('confirmed');
    expect(cartService.getCart(SESSION_B).lines).toEqual([]);
    expect(cartService.getCart(SESSION_A).itemCount).toBe(2);
    expect(orderService.getOrder(SESSION_A, orderA.orderId).status).toBe(
      'PENDING_CONFIRMATION',
    );

    const confirmationA = workflow.submitCustomerResponse(SESSION_A, 'yes');
    expect(confirmationA.kind).toBe('confirmed');
    expect(cartService.getCart(SESSION_A).lines).toEqual([]);
  });

  it('fails safely when a cart item becomes unavailable before confirmation', () => {
    const { cartService, orderService, workflow, menu } = createHarness();
    cartService.addItem(SESSION_A, 'chicken_shashlik', 1);
    const draft = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, draft.orderId);

    const item = menu.find((entry) => entry.id === 'chicken_shashlik');
    if (item === undefined) throw new Error('Expected fixture menu item.');
    item.isAvailable = false;

    const outcome = workflow.submitCustomerResponse(SESSION_A, 'yes');

    expect(outcome).toMatchObject({ kind: 'failed', code: 'ITEM_UNAVAILABLE' });
    expect(orderService.getOrder(SESSION_A, draft.orderId).status).toBe(
      'CANCELLED',
    );
    expect(cartService.getCart(SESSION_A).itemCount).toBe(1);
    expect(workflow.getPendingOrder(SESSION_A)).toBeUndefined();
  });

  it('supports a second independent order after the first is confirmed', () => {
    const { cartService, orderService, workflow } = createHarness();
    cartService.addItem(SESSION_A, 'vegetable_samosa', 1);
    const first = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, first.orderId);

    const firstConfirmation = workflow.submitCustomerResponse(SESSION_A, 'yes');
    expect(firstConfirmation.kind).toBe('confirmed');
    expect(cartService.getCart(SESSION_A).lines).toEqual([]);

    cartService.addItem(SESSION_A, 'palak_paneer', 1);
    const second = orderService.createOrderDraft(SESSION_A);
    orderService.validateOrder(SESSION_A, second.orderId);

    const secondConfirmation = workflow.submitCustomerResponse(SESSION_A, 'yes');
    expect(secondConfirmation.kind).toBe('confirmed');
    expect(second.orderId).not.toBe(first.orderId);
    expect(orderService.getOrder(SESSION_A, first.orderId).status).toBe(
      'CONFIRMED',
    );
    expect(orderService.getOrder(SESSION_A, second.orderId).status).toBe(
      'CONFIRMED',
    );
    expect(cartService.getCart(SESSION_A).lines).toEqual([]);
  });
});

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DomainError, validationError } from '../domain/errors.js';
import {
  CURRENCY,
  orderSchema,
  type Order,
  type OrderLine,
} from '../domain/types.js';
import type { CartService } from './cart.service.js';
import type { MenuService } from './menu.service.js';
import type { OrderApprovalAuthority } from './order-approval.service.js';

export const DEFAULT_PENDING_ORDER_TTL_MS = 10 * 60 * 1000;

const sessionIdSchema = z.string().regex(
  /^session_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);
const orderIdSchema = z.string().regex(
  /^ord_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);

export interface OrderService {
  createOrderDraft(sessionId: string): Order;
  getOrder(sessionId: string, orderId: string): Order;
  validateOrder(sessionId: string, orderId: string): Order;
  confirmOrder(sessionId: string, orderId: string, confirmationId?: string): Order;
  cancelOrder(sessionId: string, orderId: string): Order;
}

export interface OrderServiceOptions {
  readonly cartService: CartService;
  readonly menuService: MenuService;
  readonly approvalService: OrderApprovalAuthority;
  readonly createId?: (() => string) | undefined;
  readonly now?: (() => Date) | undefined;
  readonly pendingTtlMs?: number | undefined;
}

function validatedSessionId(sessionId: string): string {
  const result = sessionIdSchema.safeParse(sessionId);
  if (!result.success) {
    throw validationError('A valid customer session is required.');
  }
  return result.data;
}

function validatedOrderId(orderId: string): string {
  const result = orderIdSchema.safeParse(orderId);
  if (!result.success) {
    throw validationError('The order ID is invalid.');
  }
  return result.data;
}

function isoNow(clock: () => Date): string {
  const value = clock();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw validationError('The order clock returned an invalid time.');
  }
  return value.toISOString();
}

function fingerprint(lines: readonly Pick<OrderLine, 'menuItemId' | 'quantity'>[]): string {
  return [...lines]
    .sort((left, right) =>
      left.menuItemId === right.menuItemId
        ? 0
        : left.menuItemId < right.menuItemId
          ? -1
          : 1,
    )
    .map(({ menuItemId, quantity }) => `${menuItemId}:${quantity}`)
    .join('|');
}

function copyOrder(order: Order): Order {
  return orderSchema.parse({
    ...order,
    lines: order.lines.map((line) => ({ ...line })),
  });
}

export function createOrderService({
  cartService,
  menuService,
  approvalService,
  createId = randomUUID,
  now = () => new Date(),
  pendingTtlMs = DEFAULT_PENDING_ORDER_TTL_MS,
}: OrderServiceOptions): OrderService {
  if (!Number.isSafeInteger(pendingTtlMs) || pendingTtlMs <= 0) {
    throw new RangeError('pendingTtlMs must be a positive safe integer.');
  }

  const orders = new Map<string, Order>();

  function getOwnedOrder(sessionId: string, orderId: string): Order {
    const owner = validatedSessionId(sessionId);
    const id = validatedOrderId(orderId);
    const order = orders.get(id);
    if (order === undefined || order.sessionId !== owner) {
      throw new DomainError('ORDER_NOT_FOUND');
    }
    return order;
  }

  function assertCartMatchesOrder(sessionId: string, order: Order): void {
    const current = fingerprint(
      cartService.getCart(sessionId).lines.map(({ menuItemId, quantity }) => ({
        menuItemId,
        quantity,
      })),
    );
    if (current !== order.cartFingerprint) {
      throw new DomainError('ORDER_STALE');
    }
  }

  function validateCurrentAvailability(order: Order): void {
    for (const line of order.lines) {
      const item = menuService.getMenuItem(line.menuItemId);
      if (!item.isAvailable) {
        throw new DomainError('ITEM_UNAVAILABLE');
      }
      if (line.quantity > item.stockQuantity) {
        throw new DomainError('INSUFFICIENT_STOCK');
      }
    }
  }

  function store(order: Order): Order {
    const validated = orderSchema.parse(order);
    const snapshot = Object.freeze({
      ...validated,
      lines: Object.freeze(validated.lines.map((line) => Object.freeze({ ...line }))),
    }) as Order;
    orders.set(snapshot.orderId, snapshot);
    return copyOrder(snapshot);
  }

  return {
    createOrderDraft(sessionId) {
      const owner = validatedSessionId(sessionId);
      const cart = cartService.getCart(owner);
      if (cart.lines.length === 0) {
        throw new DomainError('CART_EMPTY');
      }

      const lines = cart.lines.map(({ menuItemId, quantity }) => {
        const item = menuService.getMenuItem(menuItemId);
        if (!item.isAvailable) {
          throw new DomainError('ITEM_UNAVAILABLE');
        }
        if (quantity > item.stockQuantity) {
          throw new DomainError('INSUFFICIENT_STOCK');
        }
        return {
          menuItemId: item.id,
          name: item.name,
          quantity,
          unitPriceCents: item.priceCents,
          lineTotalCents: item.priceCents * quantity,
        };
      });
      const createdAt = isoNow(now);
      const orderId = `ord_${createId()}`;
      if (orders.has(orderId)) {
        throw new DomainError('ORDER_ID_COLLISION');
      }
      const subtotalCents = lines.reduce((total, line) => total + line.lineTotalCents, 0);

      return store({
        orderId,
        sessionId: owner,
        status: 'DRAFT',
        lines,
        itemCount: lines.reduce((total, line) => total + line.quantity, 0),
        subtotalCents,
        totalCents: subtotalCents,
        currency: CURRENCY,
        cartFingerprint: fingerprint(lines),
        createdAt,
        updatedAt: createdAt,
      });
    },

    getOrder(sessionId, orderId) {
      return copyOrder(getOwnedOrder(sessionId, orderId));
    },

    validateOrder(sessionId, orderId) {
      const owner = validatedSessionId(sessionId);
      const order = getOwnedOrder(owner, orderId);
      if (order.status === 'CANCELLED') {
        throw new DomainError('ORDER_CANCELLED');
      }
      if (order.status !== 'DRAFT') {
        throw new DomainError('ORDER_INVALID_STATE');
      }
      assertCartMatchesOrder(owner, order);
      validateCurrentAvailability(order);
      const updatedAt = isoNow(now);
      const expiresAt = new Date(Date.parse(updatedAt) + pendingTtlMs).toISOString();
      const pending = orderSchema.parse({
        ...order,
        status: 'PENDING_CONFIRMATION',
        updatedAt,
        expiresAt,
      });
      approvalService.openPending(owner, pending.orderId, expiresAt);
      return store(pending);
    },

    confirmOrder(sessionId, orderId, confirmationId) {
      const owner = validatedSessionId(sessionId);
      const order = getOwnedOrder(owner, orderId);
      if (order.status === 'CANCELLED') {
        throw new DomainError('ORDER_CANCELLED');
      }
      if (order.status === 'CONFIRMED') {
        throw new DomainError('ORDER_ALREADY_CONFIRMED');
      }
      if (order.status !== 'PENDING_CONFIRMATION' || order.expiresAt === undefined) {
        throw new DomainError('ORDER_INVALID_STATE');
      }
      const confirmedAt = isoNow(now);
      if (Date.parse(confirmedAt) >= Date.parse(order.expiresAt)) {
        throw new DomainError('ORDER_EXPIRED');
      }
      if (confirmationId === undefined) {
        throw new DomainError('CONFIRMATION_REQUIRED');
      }
      assertCartMatchesOrder(owner, order);
      validateCurrentAvailability(order);

      // Clearing is synchronous and occurs only after every confirmation check succeeds.
      const confirmed = orderSchema.parse({
        ...order,
        status: 'CONFIRMED',
        updatedAt: confirmedAt,
        confirmedAt,
      });
      approvalService.consumeGrant(owner, order.orderId, confirmationId);
      cartService.clearCart(owner);
      return store(confirmed);
    },

    cancelOrder(sessionId, orderId) {
      const owner = validatedSessionId(sessionId);
      const order = getOwnedOrder(owner, orderId);
      if (order.status === 'CANCELLED') {
        throw new DomainError('ORDER_CANCELLED');
      }
      if (order.status !== 'PENDING_CONFIRMATION') {
        throw new DomainError('ORDER_INVALID_STATE');
      }
      const cancelledAt = isoNow(now);
      const cancelled = store({
        ...order,
        status: 'CANCELLED',
        updatedAt: cancelledAt,
        cancelledAt,
      });
      approvalService.clearPending(owner, order.orderId);
      return cancelled;
    },
  };
}

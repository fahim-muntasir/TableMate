import { DomainError } from '../domain/errors.js';
import type { Order } from '../domain/types.js';
import type { OrderApprovalAuthority } from './order-approval.service.js';
import type { OrderService } from './order.service.js';

export type OrderApprovalResponse =
  | { readonly kind: 'confirmed'; readonly order: Order }
  | { readonly kind: 'declined'; readonly orderId: string }
  | { readonly kind: 'resolved'; readonly orderId: string }
  | { readonly kind: 'awaiting'; readonly order: Order }
  | { readonly kind: 'missing' }
  | { readonly kind: 'expired'; readonly orderId: string }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string };

export interface OrderApprovalWorkflow {
  shouldHandleCustomerResponse(sessionId: string, response: string): boolean;
  getPendingOrder(sessionId: string): Order | undefined;
  cancelPendingOrder(sessionId: string): void;
  submitCustomerResponse(sessionId: string, response: string): OrderApprovalResponse;
}

export interface OrderApprovalWorkflowOptions {
  readonly orderService: OrderService;
  readonly approvalService: OrderApprovalAuthority;
}

const ALREADY_INACTIVE_ORDER_CODES = new Set(['ORDER_CANCELLED', 'ORDER_INVALID_STATE']);

/** Bridges direct customer input to the one-use application grant and order service. */
export function createOrderApprovalWorkflow({
  orderService,
  approvalService,
}: OrderApprovalWorkflowOptions): OrderApprovalWorkflow {
  /**
   * Cancellation is idempotent for the workflow. An order can already be
   * terminal when a late or repeated response arrives; that must not turn an
   * expired/declined result into an internal failure.
   */
  function cancelOrderIfActive(sessionId: string, orderId: string): void {
    try {
      orderService.cancelOrder(sessionId, orderId);
    } catch (error) {
      if (error instanceof DomainError && ALREADY_INACTIVE_ORDER_CODES.has(error.code)) {
        return;
      }
      throw error;
    }
  }

  return {
    shouldHandleCustomerResponse(sessionId, response) {
      const normalized = response.trim().toLowerCase();
      return approvalService.getPending(sessionId) !== undefined ||
        (approvalService.isResolved(sessionId) && ['yes', 'y', 'no', 'n'].includes(normalized));
    },

    getPendingOrder(sessionId) {
      const pending = approvalService.getPending(sessionId);
      return pending === undefined
        ? undefined
        : orderService.getOrder(pending.sessionId, pending.orderId);
    },

    cancelPendingOrder(sessionId) {
      const pending = approvalService.getPending(sessionId);
      if (pending === undefined) return;
      cancelOrderIfActive(sessionId, pending.orderId);
      approvalService.clearPending(sessionId, pending.orderId);
    },

    submitCustomerResponse(sessionId, response) {
      let approvedOrderId: string | undefined;
      try {
        const decision = approvalService.recordCustomerResponse(sessionId, response);
        if (decision.kind === 'missing') return { kind: 'missing' };
        if (decision.kind === 'resolved') return decision;
        if (decision.kind === 'expired') {
          cancelOrderIfActive(sessionId, decision.orderId);
          approvalService.clearPending(sessionId, decision.orderId);
          return decision;
        }
        if (decision.kind === 'awaiting') {
          return {
            kind: 'awaiting',
            order: orderService.getOrder(sessionId, decision.orderId),
          };
        }
        if (decision.kind === 'declined') {
          cancelOrderIfActive(sessionId, decision.orderId);
          approvalService.clearPending(sessionId, decision.orderId);
          return { kind: 'declined', orderId: decision.orderId };
        }

        approvedOrderId = decision.orderId;
        const order = orderService.confirmOrder(
          sessionId,
          decision.orderId,
          decision.confirmationId,
        );
        approvalService.clearPending(sessionId, decision.orderId);
        return { kind: 'confirmed', order };
      } catch (error) {
        if (error instanceof DomainError) {
          if (approvedOrderId !== undefined) {
            try {
              orderService.cancelOrder(sessionId, approvedOrderId);
            } catch {
              // Preserve the original confirmation failure; no model-facing details escape.
            }
            approvalService.clearPending(sessionId, approvedOrderId);
          }
          return { kind: 'failed', code: error.code, message: error.safeMessage };
        }
        if (approvedOrderId !== undefined) {
          try {
            orderService.cancelOrder(sessionId, approvedOrderId);
          } catch {
            // Keep internal failures out of the customer response.
          }
          approvalService.clearPending(sessionId, approvedOrderId);
        }
        return {
          kind: 'failed',
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong while processing that confirmation. Please try again.',
        };
      }
    },
  };
}

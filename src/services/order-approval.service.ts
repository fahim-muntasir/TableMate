import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DomainError, validationError } from '../domain/errors.js';

const sessionIdSchema = z.string().regex(
  /^session_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);
const orderIdSchema = z.string().regex(
  /^ord_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);
const confirmationIdSchema = z.string().regex(
  /^conf_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);
const customerResponseSchema = z.string().max(2_000);

export type CustomerApprovalDecision =
  | { readonly kind: 'approved'; readonly orderId: string; readonly confirmationId: string }
  | { readonly kind: 'declined'; readonly orderId: string }
  | { readonly kind: 'awaiting'; readonly orderId: string }
  | { readonly kind: 'resolved'; readonly orderId: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'expired'; readonly orderId: string };

export interface PendingOrderApproval {
  readonly sessionId: string;
  readonly orderId: string;
  readonly expiresAt: string;
}

export interface OrderApprovalAuthority {
  openPending(sessionId: string, orderId: string, expiresAt: string): void;
  getPending(sessionId: string): PendingOrderApproval | undefined;
  isResolved(sessionId: string): boolean;
  recordCustomerResponse(sessionId: string, response: string): CustomerApprovalDecision;
  consumeGrant(sessionId: string, orderId: string, confirmationId: string): void;
  clearPending(sessionId: string, orderId: string): void;
}

export interface OrderApprovalServiceOptions {
  readonly createId?: (() => string) | undefined;
  readonly now?: (() => Date) | undefined;
}

type ApprovalState = 'AWAITING' | 'APPROVED' | 'DECLINED' | 'CONSUMED' | 'EXPIRED';

interface ApprovalRecord extends PendingOrderApproval {
  state: ApprovalState;
  confirmationId?: string;
}

function validSessionId(sessionId: string): string {
  const result = sessionIdSchema.safeParse(sessionId);
  if (!result.success) throw validationError('A valid customer session is required.');
  return result.data;
}

function validOrderId(orderId: string): string {
  const result = orderIdSchema.safeParse(orderId);
  if (!result.success) throw validationError('The order ID is invalid.');
  return result.data;
}

function currentTime(now: () => Date): number {
  const value = now();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw validationError('The order clock returned an invalid time.');
  }
  return value.getTime();
}

/** Application-owned one-use grants. This service has no agent or terminal dependency. */
export function createOrderApprovalService({
  createId = randomUUID,
  now = () => new Date(),
}: OrderApprovalServiceOptions = {}): OrderApprovalAuthority {
  const records = new Map<string, ApprovalRecord>();

  return {
    openPending(sessionId, orderId, expiresAt) {
      const owner = validSessionId(sessionId);
      const id = validOrderId(orderId);
      const expires = Date.parse(expiresAt);
      if (!Number.isFinite(expires) || expires <= currentTime(now)) {
        throw new DomainError('ORDER_EXPIRED');
      }
      const existing = records.get(owner);
      if (existing?.state === 'AWAITING' && Date.parse(existing.expiresAt) > currentTime(now)) {
        throw new DomainError('ORDER_INVALID_STATE');
      }
      records.set(owner, { sessionId: owner, orderId: id, expiresAt, state: 'AWAITING' });
    },

    getPending(sessionId) {
      const owner = validSessionId(sessionId);
      const record = records.get(owner);
      if (record === undefined || record.state !== 'AWAITING') return undefined;
      return { sessionId: record.sessionId, orderId: record.orderId, expiresAt: record.expiresAt };
    },

    isResolved(sessionId) {
      const record = records.get(validSessionId(sessionId));
      return record?.state === 'CONSUMED' || record?.state === 'DECLINED' || record?.state === 'EXPIRED';
    },

    recordCustomerResponse(sessionId, response) {
      const owner = validSessionId(sessionId);
      const validResponse = customerResponseSchema.safeParse(response);
      if (!validResponse.success) {
        throw validationError('The customer response is invalid.');
      }
      const record = records.get(owner);
      if (record === undefined || record.state !== 'AWAITING') {
        return record?.state === 'EXPIRED'
          ? { kind: 'expired', orderId: record.orderId }
          : record?.state === 'CONSUMED' || record?.state === 'DECLINED'
            ? { kind: 'resolved', orderId: record.orderId }
          : { kind: 'missing' };
      }
      if (currentTime(now) >= Date.parse(record.expiresAt)) {
        record.state = 'EXPIRED';
        return { kind: 'expired', orderId: record.orderId };
      }

      const answer = validResponse.data.trim().toLowerCase();
      if (answer === 'yes' || answer === 'y') {
        const confirmationId = `conf_${createId()}`;
        if (!confirmationIdSchema.safeParse(confirmationId).success) {
          throw validationError('The confirmation identifier is invalid.');
        }
        record.state = 'APPROVED';
        record.confirmationId = confirmationId;
        return { kind: 'approved', orderId: record.orderId, confirmationId };
      }
      if (answer === 'no' || answer === 'n') {
        record.state = 'DECLINED';
        return { kind: 'declined', orderId: record.orderId };
      }
      return { kind: 'awaiting', orderId: record.orderId };
    },

    consumeGrant(sessionId, orderId, confirmationId) {
      const owner = validSessionId(sessionId);
      const id = validOrderId(orderId);
      if (!confirmationIdSchema.safeParse(confirmationId).success) {
        throw new DomainError('CONFIRMATION_REQUIRED');
      }
      const record = records.get(owner);
      if (record === undefined || record.orderId !== id) {
        throw new DomainError('CONFIRMATION_REQUIRED');
      }
      if (currentTime(now) >= Date.parse(record.expiresAt)) {
        record.state = 'EXPIRED';
        throw new DomainError('CONFIRMATION_EXPIRED');
      }
      if (record.state === 'CONSUMED') {
        throw new DomainError('CONFIRMATION_ALREADY_USED');
      }
      if (record.state !== 'APPROVED' || record.confirmationId !== confirmationId) {
        throw new DomainError('CONFIRMATION_REQUIRED');
      }
      record.state = 'CONSUMED';
    },

    clearPending(sessionId, orderId) {
      const owner = validSessionId(sessionId);
      const id = validOrderId(orderId);
      const record = records.get(owner);
      if (
        record?.orderId === id &&
        record.state !== 'CONSUMED' &&
        record.state !== 'DECLINED' &&
        record.state !== 'EXPIRED'
      ) {
        records.delete(owner);
      }
    },
  };
}

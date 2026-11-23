import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../src/domain/errors.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';

const SESSION_A = 'session_00000000-0000-4000-8000-000000000001';
const SESSION_B = 'session_00000000-0000-4000-8000-000000000002';
const ORDER_A = 'ord_00000000-0000-4000-8000-000000000001';
const ORDER_B = 'ord_00000000-0000-4000-8000-000000000002';
const EXPIRES = '2026-11-23T00:10:00.000Z';

function harness() {
  let milliseconds = Date.parse('2026-11-23T00:00:00.000Z');
  let id = 1;
  const service = createOrderApprovalService({
    createId: () => `00000000-0000-4000-8000-${String(id++).padStart(12, '0')}`,
    now: () => new Date(milliseconds),
  });
  return { service, advance(ms: number) { milliseconds += ms; } };
}

function expectCode(run: () => unknown, code: string) {
  expect(run).toThrowError(expect.objectContaining({ code }));
}

describe('OrderApprovalService', () => {
  it('stores pending confirmation per session and binds approval to the exact order', () => {
    const { service } = harness();
    service.openPending(SESSION_A, ORDER_A, EXPIRES);

    expect(service.getPending(SESSION_A)).toMatchObject({ sessionId: SESSION_A, orderId: ORDER_A });
    expect(service.getPending(SESSION_B)).toBeUndefined();
    expect(service.recordCustomerResponse(SESSION_B, 'yes')).toEqual({ kind: 'missing' });
    expectCode(() => service.consumeGrant(SESSION_A, ORDER_B, 'conf_00000000-0000-4000-8000-000000000001'), 'CONFIRMATION_REQUIRED');
  });

  it('accepts only an explicit yes or y response and consumes its one-use grant', () => {
    const { service } = harness();
    service.openPending(SESSION_A, ORDER_A, EXPIRES);
    expect(service.recordCustomerResponse(SESSION_A, 'yes please')).toEqual({ kind: 'awaiting', orderId: ORDER_A });
    const approval = service.recordCustomerResponse(SESSION_A, 'y');
    expect(approval.kind).toBe('approved');
    if (approval.kind !== 'approved') throw new Error('expected approval');

    service.consumeGrant(SESSION_A, ORDER_A, approval.confirmationId);
    expectCode(() => service.consumeGrant(SESSION_A, ORDER_A, approval.confirmationId), 'CONFIRMATION_ALREADY_USED');
  });

  it('records customer rejection without issuing an approval grant', () => {
    const { service } = harness();
    service.openPending(SESSION_A, ORDER_A, EXPIRES);

    expect(service.recordCustomerResponse(SESSION_A, 'no')).toEqual({ kind: 'declined', orderId: ORDER_A });
    expect(service.recordCustomerResponse(SESSION_A, 'yes')).toEqual({ kind: 'resolved', orderId: ORDER_A });
  });

  it('requires a pending application state before accepting a customer response', () => {
    const { service } = harness();
    expect(service.recordCustomerResponse(SESSION_A, 'yes')).toEqual({ kind: 'missing' });
  });

  it('rejects oversized customer confirmation input', () => {
    const { service } = harness();
    service.openPending(SESSION_A, ORDER_A, EXPIRES);
    expectCode(() => service.recordCustomerResponse(SESSION_A, 'y'.repeat(2_001)), 'VALIDATION_ERROR');
    expect(service.getPending(SESSION_A)?.orderId).toBe(ORDER_A);
  });

  it('expires pending approvals at the expiry boundary and rejects their grants', () => {
    const { service, advance } = harness();
    service.openPending(SESSION_A, ORDER_A, EXPIRES);
    advance(10 * 60 * 1000);

    expect(service.recordCustomerResponse(SESSION_A, 'yes')).toEqual({ kind: 'expired', orderId: ORDER_A });
    expectCode(() => service.consumeGrant(SESSION_A, ORDER_A, 'conf_00000000-0000-4000-8000-000000000001'), 'CONFIRMATION_EXPIRED');
  });

  it('rejects a second live order confirmation in the same session', () => {
    const { service } = harness();
    service.openPending(SESSION_A, ORDER_A, EXPIRES);
    expectCode(() => service.openPending(SESSION_A, ORDER_B, EXPIRES), 'ORDER_INVALID_STATE');
  });

  it('rejects invalid identifiers safely', () => {
    const { service } = harness();
    expect(() => service.openPending('bad-session', ORDER_A, EXPIRES)).toThrow(DomainError);
  });
});

import { describe, expect, it } from 'vitest';
import {
  createOrderDraftParameters,
  createOrderTools,
  getOrderParameters,
  validateOrderParameters,
} from '../../../../src/agent/tools/order.tools.js';
import { createCartService } from '../../../../src/services/cart.service.js';
import { createMenuService } from '../../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../../src/services/order-approval.service.js';
import { createOrderService } from '../../../../src/services/order.service.js';

const SESSION = 'session_00000000-0000-4000-8000-000000000001';
const ORDER_ID = 'ord_00000000-0000-4000-8000-000000000001';

describe('order agent tools', () => {
  it('validates strict inputs without exposing session IDs or approval arguments', () => {
    expect(createOrderDraftParameters.safeParse({}).success).toBe(true);
    expect(createOrderDraftParameters.safeParse({ sessionId: SESSION }).success).toBe(false);
    expect(createOrderDraftParameters.safeParse({ confirmationId: 'conf_x' }).success).toBe(false);
    expect(getOrderParameters.safeParse({ orderId: ORDER_ID }).success).toBe(true);
    expect(getOrderParameters.safeParse({ orderId: ORDER_ID, sessionId: SESSION }).success).toBe(false);
    expect(validateOrderParameters.safeParse({ orderId: ORDER_ID, priceCents: 1 }).success).toBe(false);
  });

  it('registers every order tool with provider-strict schemas', () => {
    const menuService = createMenuService();
    const cartService = createCartService(menuService);
    const approvalService = createOrderApprovalService();
    const orderService = createOrderService({ cartService, menuService, approvalService });
    const tools = createOrderTools({ orderService });

    for (const definition of Object.values(tools)) {
      expect(definition.strict).toBe(true);
    }
  });

  it('creates and validates orders from trusted application context only', async () => {
    const menuService = createMenuService();
    const cartService = createCartService(menuService);
    const approvalService = createOrderApprovalService({
      createId: () => '00000000-0000-4000-8000-000000000002',
      now: () => new Date('2026-11-23T00:00:00.000Z'),
    });
    const orderService = createOrderService({
      cartService,
      menuService,
      approvalService,
      createId: () => '00000000-0000-4000-8000-000000000001',
      now: () => new Date('2026-11-23T00:00:00.000Z'),
    });
    const tools = createOrderTools({ orderService });
    cartService.addItem(SESSION, 'vegetable_samosa', 2);
    const execute = async (name: 'create_order_draft' | 'validate_order', input: unknown) => {
      const tool = tools[name] as unknown as {
        execute(input: unknown, options: {
          toolCallId: string;
          messages: unknown[];
          context: { sessionId: string };
        }): Promise<unknown> | unknown;
      };
      return await tool.execute(input, {
        toolCallId: 'call_test',
        messages: [],
        context: { sessionId: SESSION },
      });
    };

    const draft = await execute('create_order_draft', {});
    expect(draft).toMatchObject({ ok: true, data: { status: 'DRAFT', sessionId: SESSION } });
    const pending = await execute('validate_order', { orderId: ORDER_ID });
    expect(pending).toMatchObject({ ok: true, data: { status: 'PENDING_CONFIRMATION' } });
    expect(Object.keys(tools)).not.toContain('confirm_order');
  });
});

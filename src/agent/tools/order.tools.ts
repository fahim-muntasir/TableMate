import { tool } from 'ai';
import { z } from 'zod';
import type { Logger } from '../../logging/logger.js';
import type { OrderService } from '../../services/order.service.js';
import { runTool } from './result.js';

const orderSessionContextSchema = z.strictObject({
  sessionId: z.string().trim().min(1).max(128),
});
const orderIdSchema = z.string().regex(
  /^ord_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
);

export const createOrderDraftParameters = z.strictObject({});
export const getOrderParameters = z.strictObject({ orderId: orderIdSchema });
export const validateOrderParameters = z.strictObject({ orderId: orderIdSchema });

export interface OrderToolOptions {
  readonly orderService: OrderService;
  readonly logger?: Logger | undefined;
}

/** The agent can prepare and inspect orders, but cannot approve or confirm them. */
export function createOrderTools({ orderService, logger }: OrderToolOptions) {
  const context = { contextSchema: orderSessionContextSchema, strict: true } as const;
  return {
    create_order_draft: tool({
      ...context,
      description: 'Create an immutable order draft from the current cart using backend menu data.',
      inputSchema: createOrderDraftParameters,
      execute: (_input, { context: { sessionId } }) =>
        runTool('create_order_draft', logger, () =>
          orderService.createOrderDraft(sessionId),
        ),
    }),
    get_order: tool({
      ...context,
      description: 'Retrieve an order belonging to the current customer session.',
      inputSchema: getOrderParameters,
      execute: ({ orderId }, { context: { sessionId } }) =>
        runTool('get_order', logger, () => orderService.getOrder(sessionId, orderId)),
    }),
    validate_order: tool({
      ...context,
      description: 'Check current availability and move an order draft to pending customer confirmation.',
      inputSchema: validateOrderParameters,
      execute: ({ orderId }, { context: { sessionId } }) =>
        runTool('validate_order', logger, () =>
          orderService.validateOrder(sessionId, orderId),
        ),
    }),
  };
}

export type OrderToolSet = ReturnType<typeof createOrderTools>;

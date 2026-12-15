import {
  apiEnvelopeSchema,
  orderParamsSchema,
  orderResponseDataSchema,
  pendingOrderResponseDataSchema,
  type OrderData,
} from '@tablemate/contracts';
import {
  createBrowserClient,
  type BrowserClientOptions,
} from '../http/browser-client';
import { WebApiError } from '../web-api-error';

const PENDING_ERROR =
  'We could not check your pending order right now. Please try again.';
const ORDER_ERROR = 'We could not load that order right now. Please try again.';
const INVALID_ORDER = 'That order link is not valid.';

export interface OrderApi {
  /** Returns the one pending confirmation, or null when there is none. */
  getPendingOrder(): Promise<OrderData | null>;
  /** Reads one public order snapshot by its public `ord_` identifier. */
  getOrder(orderId: string): Promise<OrderData>;
}

function validatedOrderId(orderId: string): string {
  const parsed = orderParamsSchema.safeParse({ orderId });
  if (!parsed.success) {
    throw new WebApiError(INVALID_ORDER, false);
  }
  return parsed.data.orderId;
}

function orderPath(orderId: string): string {
  return `/api/v1/orders/${encodeURIComponent(orderId)}`;
}

/**
 * Browser order reads. Confirmation is deliberately absent: yes/no remains a
 * normal chat turn handled by the backend approval workflow.
 */
export function createOrderApi(options: BrowserClientOptions = {}): OrderApi {
  const client = createBrowserClient(options);

  return {
    async getPendingOrder() {
      const data = await client.get(
        '/api/v1/orders/pending',
        apiEnvelopeSchema(pendingOrderResponseDataSchema),
        PENDING_ERROR,
      );

      return data.order;
    },

    async getOrder(orderId) {
      const id = validatedOrderId(orderId);

      const data = await client.get(
        orderPath(id),
        apiEnvelopeSchema(orderResponseDataSchema),
        ORDER_ERROR,
      );

      return data.order;
    },
  };
}

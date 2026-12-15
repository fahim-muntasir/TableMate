import type { OrderData } from '@tablemate/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WebApiError } from '../web-api-error';
import { createOrderApi, type OrderApi } from './order-api';

const STATUS_FALLBACK =
  'We could not check your order status right now. Please try again.';

export interface UseOrderStatusOptions {
  readonly api?: OrderApi;
}

export interface OrderStatusController {
  /** The one order currently awaiting confirmation, if any. */
  readonly pending: OrderData | null;
  /** The last order read back by its captured public ID. */
  readonly order: OrderData | null;
  readonly error: string | null;
  readonly isRefreshing: boolean;
  readonly hasContext: boolean;
  /** Reads pending state, then re-reads the captured order after it resolves. */
  refresh(): Promise<void>;
  /** Clears local order state after a successful session reset. */
  reset(): void;
}

function customerMessage(error: unknown, fallback: string): string {
  return error instanceof WebApiError ? error.customerMessage : fallback;
}

/**
 * Mirrors backend approval state for the chat surface. It never confirms an
 * order: the order ID is captured only so a resolved order can be read back
 * after the pending endpoint returns to null.
 */
export function useOrderStatus(
  options: UseOrderStatusOptions = {},
): OrderStatusController {
  const api = useMemo(
    () => options.api ?? createOrderApi(),
    [options.api],
  );

  const [pending, setPending] = useState<OrderData | null>(null);
  const [order, setOrder] = useState<OrderData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasContext, setHasContext] = useState(false);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const capturedOrderIdRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsRefreshing(true);

    try {
      const nextPending = await api.getPendingOrder();
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      if (nextPending !== null) {
        capturedOrderIdRef.current = nextPending.orderId;
        setPending(nextPending);
        setOrder(null);
        setHasContext(true);
        setError(null);
        return;
      }

      setPending(null);
      const orderId = capturedOrderIdRef.current;
      if (orderId === null) {
        setOrder(null);
        setError(null);
        return;
      }

      const resolved = await api.getOrder(orderId);
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      setOrder(resolved);
      setHasContext(true);
      setError(null);
    } catch (caught) {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      setError(customerMessage(caught, STATUS_FALLBACK));
      setHasContext(
        (current) => current || capturedOrderIdRef.current !== null,
      );
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setIsRefreshing(false);
      }
    }
  }, [api]);

  const reset = useCallback(() => {
    requestIdRef.current += 1;
    capturedOrderIdRef.current = null;
    setPending(null);
    setOrder(null);
    setError(null);
    setHasContext(false);
    setIsRefreshing(false);
  }, []);

  return {
    pending,
    order,
    error,
    isRefreshing,
    hasContext,
    refresh,
    reset,
  };
}

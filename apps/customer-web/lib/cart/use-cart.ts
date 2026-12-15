import type { CartData, OrderData } from '@tablemate/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WebApiError } from '../web-api-error';
import { createOrderApi, type OrderApi } from '../orders/order-api';
import { createCartApi, type CartApi } from './cart-api';

export type CartStatus = 'loading' | 'ready' | 'no-session' | 'error';

const LOAD_FALLBACK =
  'We could not load your cart right now. Please try again.';
const UPDATE_FALLBACK =
  'We could not update that item right now. Please try again.';
const REMOVE_FALLBACK =
  'We could not remove that item right now. Please try again.';

export interface UseCartOptions {
  readonly api?: CartApi;
  readonly orderApi?: OrderApi;
}

export interface CartController {
  readonly status: CartStatus;
  readonly cart: CartData | null;
  readonly pendingOrder: OrderData | null;
  readonly error: string | null;
  readonly isRefreshing: boolean;
  readonly mutatingItemId: string | null;
  readonly busy: boolean;
  reload(): Promise<void>;
  retry(): Promise<void>;
  changeQuantity(menuItemId: string, quantity: number): Promise<void>;
  removeItem(menuItemId: string): Promise<void>;
}

function customerMessage(error: unknown, fallback: string): string {
  return error instanceof WebApiError ? error.customerMessage : fallback;
}

function isExpiredSession(error: unknown): boolean {
  return error instanceof WebApiError && error.status === 401;
}

/**
 * Owns the cart page view state. Every rendered amount comes from a backend
 * response; the hook never derives a price or total from browser state.
 */
export function useCart(options: UseCartOptions = {}): CartController {
  const api = useMemo(() => options.api ?? createCartApi(), [options.api]);
  const orderApi = useMemo(
    () => options.orderApi ?? createOrderApi(),
    [options.orderApi],
  );

  const [status, setStatus] = useState<CartStatus>('loading');
  const [cart, setCart] = useState<CartData | null>(null);
  const [pendingOrder, setPendingOrder] = useState<OrderData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [mutatingItemId, setMutatingItemId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const mutatingRef = useRef(false);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsRefreshing(true);

    const [cartResult, pendingResult] = await Promise.allSettled([
      api.getCart(),
      orderApi.getPendingOrder(),
    ]);

    if (!mountedRef.current || requestId !== requestIdRef.current) {
      return;
    }

    if (cartResult.status === 'fulfilled') {
      setCart(cartResult.value);
      setStatus('ready');
      setError(null);
    } else if (isExpiredSession(cartResult.reason)) {
      setCart(null);
      setStatus('no-session');
      setError(null);
    } else {
      setStatus('error');
      setError(customerMessage(cartResult.reason, LOAD_FALLBACK));
    }

    // A pending-order failure must never break the cart itself. Keep the last
    // known banner instead of clearing it on a transient read failure.
    if (pendingResult.status === 'fulfilled') {
      setPendingOrder(pendingResult.value);
    }

    if (mountedRef.current && requestId === requestIdRef.current) {
      setIsRefreshing(false);
    }
  }, [api, orderApi]);

  useEffect(() => {
    mountedRef.current = true;
    void load();

    function refreshOnFocus(): void {
      void load();
    }

    function refreshOnVisibility(): void {
      if (document.visibilityState === 'visible') {
        void load();
      }
    }

    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnVisibility);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnVisibility);
    };
  }, [load]);

  const mutate = useCallback(
    async (
      menuItemId: string,
      operation: () => Promise<CartData>,
      fallback: string,
    ): Promise<void> => {
      if (mutatingRef.current) {
        return;
      }

      // Invalidate any in-flight read so a late GET cannot overwrite the
      // authoritative cart returned by this mutation.
      requestIdRef.current += 1;
      mutatingRef.current = true;
      setIsRefreshing(false);
      setMutatingItemId(menuItemId);
      setError(null);

      try {
        const next = await operation();
        if (!mountedRef.current) {
          return;
        }

        requestIdRef.current += 1;
        setCart(next);
        setStatus('ready');
      } catch (caught) {
        if (!mountedRef.current) {
          return;
        }

        requestIdRef.current += 1;
        if (isExpiredSession(caught)) {
          setCart(null);
          setStatus('no-session');
        } else {
          // Keep the last authoritative cart visible; the mutation did not
          // succeed and no price or total may be guessed locally.
          setError(customerMessage(caught, fallback));
        }
      } finally {
        mutatingRef.current = false;
        if (mountedRef.current) {
          setMutatingItemId(null);
        }
      }
    },
    [],
  );

  const changeQuantity = useCallback(
    (menuItemId: string, quantity: number) =>
      mutate(
        menuItemId,
        () => api.updateQuantity(menuItemId, quantity),
        UPDATE_FALLBACK,
      ),
    [api, mutate],
  );

  const removeItem = useCallback(
    (menuItemId: string) =>
      mutate(menuItemId, () => api.removeItem(menuItemId), REMOVE_FALLBACK),
    [api, mutate],
  );

  return {
    status,
    cart,
    pendingOrder,
    error,
    isRefreshing,
    mutatingItemId,
    busy:
      status === 'loading' ||
      isRefreshing ||
      mutatingItemId !== null,
    reload: load,
    retry: load,
    changeQuantity,
    removeItem,
  };
}

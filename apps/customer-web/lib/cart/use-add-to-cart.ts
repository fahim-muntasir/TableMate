import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WebApiError } from '../web-api-error';
import { createCartApi, type CartApi } from './cart-api';

export interface AddToCartFeedback {
  readonly tone: 'success' | 'error';
  readonly message: string;
}

export interface AddToCartController {
  readonly addingItemId: string | null;
  readonly feedback: AddToCartFeedback | null;
  addItem(menuItemId: string): Promise<boolean>;
  dismissFeedback(): void;
}

export interface UseAddToCartOptions {
  readonly api?: CartApi;
}

const ADD_FALLBACK =
  'We could not add that item to your cart right now. Please try again.';

/**
 * Adds one item through the backend cart API. The browser never mutates a
 * cart locally and never derives prices or totals; every result shown here is
 * based on a validated backend response.
 */
export function useAddToCart(
  options: UseAddToCartOptions = {},
): AddToCartController {
  const api = useMemo(() => options.api ?? createCartApi(), [options.api]);
  const [addingItemId, setAddingItemId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AddToCartFeedback | null>(null);

  const addingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const addItem = useCallback(
    async (menuItemId: string): Promise<boolean> => {
      if (addingRef.current) {
        return false;
      }

      addingRef.current = true;
      setAddingItemId(menuItemId);
      setFeedback(null);

      try {
        await api.addItem(menuItemId, 1);
        if (!mountedRef.current) {
          return true;
        }

        setFeedback({ tone: 'success', message: 'Added to your cart.' });
        return true;
      } catch (caught) {
        if (!mountedRef.current) {
          return false;
        }

        setFeedback({
          tone: 'error',
          message:
            caught instanceof WebApiError ? caught.customerMessage : ADD_FALLBACK,
        });
        return false;
      } finally {
        addingRef.current = false;
        if (mountedRef.current) {
          setAddingItemId(null);
        }
      }
    },
    [api],
  );

  const dismissFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return { addingItemId, feedback, addItem, dismissFeedback };
}

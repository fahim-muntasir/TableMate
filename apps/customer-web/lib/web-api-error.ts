/**
 * A safe, customer-readable API failure. Never carries the raw payload.
 * Shared by the server menu client and the browser adapters so all surfaces
 * report the same kind of safe failure.
 */
export class WebApiError extends Error {
  readonly customerMessage: string;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(customerMessage: string, retryable: boolean, status?: number) {
    super(customerMessage);
    this.name = 'WebApiError';
    this.customerMessage = customerMessage;
    this.retryable = retryable;

    // exactOptionalPropertyTypes: omit the field rather than storing undefined.
    if (status !== undefined) {
      this.status = status;
    }
  }
}

/**
 * A mid-session 401 means the signed guest cookie expired or was lost. The
 * backend message is accurate but not actionable, so every browser surface
 * uses the same recovery hint.
 */
export const SESSION_EXPIRED_MESSAGE =
  'Your guest session has expired. Please reload the page to continue.';

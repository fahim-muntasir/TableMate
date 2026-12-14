/**
 * A safe, customer-readable API failure. Never carries the raw payload.
 * Shared by the server menu client and the browser chat adapter so both
 * surfaces report the same kind of safe failure.
 */
export class WebApiError extends Error {
  readonly customerMessage: string;
  readonly retryable: boolean;

  constructor(customerMessage: string, retryable: boolean) {
    super(customerMessage);
    this.name = 'WebApiError';
    this.customerMessage = customerMessage;
    this.retryable = retryable;
  }
}

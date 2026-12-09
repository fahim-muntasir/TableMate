/**
 * Domain error taxonomy shared by services, tools, and tests. Codes and their
 * default retryable flags match docs/AGENT_DESIGN.md section 4.2.
 *
 * Services throw `DomainError` instead of raw strings so the tool layer can map
 * failures to a stable result envelope without inspecting error messages.
 */

export const TOOL_ERROR_CODES = [
  'VALIDATION_ERROR',
  'MENU_ITEM_NOT_FOUND',
  'ITEM_UNAVAILABLE',
  'INSUFFICIENT_STOCK',
  'INVALID_QUANTITY',
  'CART_EMPTY',
  'CART_ITEM_NOT_FOUND',
  'CART_LIMIT_EXCEEDED',
  'DRAFT_NOT_FOUND',
  'DRAFT_STALE',
  'CONFIRMATION_REQUIRED',
  'CONFIRMATION_EXPIRED',
  'CONFIRMATION_ALREADY_USED',
  'ORDER_ALREADY_PLACED',
  'ORDER_NOT_FOUND',
  'ORDER_EXPIRED',
  'ORDER_CANCELLED',
  'ORDER_ALREADY_CONFIRMED',
  'ORDER_INVALID_STATE',
  'ORDER_STALE',
  'ORDER_ID_COLLISION',
  'SESSION_NOT_FOUND',
  'UNAUTHORIZED_SESSION_ACCESS',
  'RESTAURANT_NOT_FOUND',
  'RESTAURANT_ALREADY_EXISTS',
  'RESTAURANT_PROFILE_NOT_FOUND',
  'KNOWLEDGE_CATEGORY_NOT_FOUND',
  'KNOWLEDGE_DOCUMENT_NOT_FOUND',
  'KNOWLEDGE_DOCUMENT_ALREADY_EXISTS',
  'KNOWLEDGE_RETRIEVAL_FAILED',
  'INTERNAL_ERROR',
] as const;

export type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number];

const RETRYABLE_CODES: ReadonlySet<ToolErrorCode> = new Set<ToolErrorCode>([
  'INSUFFICIENT_STOCK',
  'INTERNAL_ERROR',
]);

/**
 * Customer-safe defaults. They never contain stack traces, file paths, provider
 * payloads, or internal identifiers.
 */
const DEFAULT_SAFE_MESSAGES: Readonly<Record<ToolErrorCode, string>> = {
  VALIDATION_ERROR: 'Some of the request details were not valid.',
  MENU_ITEM_NOT_FOUND: 'That menu item does not exist.',
  ITEM_UNAVAILABLE: 'That item is not available right now.',
  INSUFFICIENT_STOCK: 'There is not enough stock for that quantity.',
  INVALID_QUANTITY: 'Quantity must be a whole number between 1 and 20.',
  CART_EMPTY: 'The cart is empty.',
  CART_ITEM_NOT_FOUND: 'That item is not in the cart.',
  CART_LIMIT_EXCEEDED: 'The cart limit has been reached.',
  DRAFT_NOT_FOUND: 'There is no order draft for this session.',
  DRAFT_STALE: 'The order draft is no longer valid. Please review the cart again.',
  CONFIRMATION_REQUIRED: 'The order needs confirmation before it can be placed.',
  CONFIRMATION_EXPIRED: 'The confirmation expired. Please confirm the order again.',
  CONFIRMATION_ALREADY_USED: 'That confirmation was already used.',
  ORDER_ALREADY_PLACED: 'This draft has already been placed as an order.',
  ORDER_NOT_FOUND: 'That order could not be found for this session.',
  ORDER_EXPIRED: 'This order draft has expired. Please create a new one.',
  ORDER_CANCELLED: 'This order was cancelled and cannot be confirmed.',
  ORDER_ALREADY_CONFIRMED: 'This order has already been confirmed.',
  ORDER_INVALID_STATE: 'This order cannot be changed in its current state.',
  ORDER_STALE: 'The cart changed after this order draft was created. Please create a new draft.',
  ORDER_ID_COLLISION: 'An order could not be created. Please try again.',
  SESSION_NOT_FOUND: 'The session could not be found.',
  UNAUTHORIZED_SESSION_ACCESS: 'That session is not accessible.',
  RESTAURANT_NOT_FOUND: 'That restaurant does not exist.',
  RESTAURANT_ALREADY_EXISTS: 'That restaurant already exists.',
  RESTAURANT_PROFILE_NOT_FOUND: 'That restaurant profile does not exist.',
  KNOWLEDGE_CATEGORY_NOT_FOUND:
    'That knowledge category does not exist for this restaurant.',
  KNOWLEDGE_DOCUMENT_NOT_FOUND:
    'That knowledge document does not exist for this restaurant.',
  KNOWLEDGE_DOCUMENT_ALREADY_EXISTS:
    'A knowledge document with that key already exists for this restaurant.',
  KNOWLEDGE_RETRIEVAL_FAILED: 'Restaurant knowledge is unavailable right now.',
  INTERNAL_ERROR: 'Something went wrong. Please try again.',
};

export interface DomainErrorOptions {
  readonly cause?: unknown;
}

export class DomainError extends Error {
  readonly code: ToolErrorCode;
  readonly retryable: boolean;
  readonly safeMessage: string;

  constructor(
    code: ToolErrorCode,
    safeMessage: string = DEFAULT_SAFE_MESSAGES[code],
    options?: DomainErrorOptions,
  ) {
    super(safeMessage, options);
    this.name = 'DomainError';
    this.code = code;
    this.retryable = RETRYABLE_CODES.has(code);
    this.safeMessage = safeMessage;
  }
}

export function validationError(detail: string): DomainError {
  return new DomainError('VALIDATION_ERROR', detail);
}

export function menuItemNotFound(menuItemId: string): DomainError {
  return new DomainError(
    'MENU_ITEM_NOT_FOUND',
    `Menu item "${menuItemId}" was not found.`,
  );
}

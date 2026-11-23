import type { CartView } from '../domain/types.js';

function formatBdt(amountInPoisha: number): string {
  const taka = Math.floor(amountInPoisha / 100);
  const poisha = String(amountInPoisha % 100).padStart(2, '0');
  return `BDT ${taka}.${poisha}`;
}

/** Formats only backend cart data; model prose is never used for totals. */
export function renderCart(cart: CartView): string {
  if (cart.lines.length === 0) {
    return 'Cart is empty.';
  }

  const lines = cart.lines.map((line) =>
    `- ${line.name} x ${line.quantity} - ${formatBdt(line.unitPriceCents)} each; line total ${formatBdt(line.lineTotalCents)}`,
  );

  return [
    'Your cart:',
    ...lines,
    `Items: ${cart.itemCount}`,
    `Subtotal: ${formatBdt(cart.subtotalCents)}`,
    `Total: ${formatBdt(cart.totalCents)}`,
  ].join('\n');
}

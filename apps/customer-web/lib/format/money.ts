const CURRENCY_LABEL = 'BDT';

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats integer poisha for display without floating-point arithmetic.
 * `25000` becomes `BDT 250.00`; `123456789` becomes `BDT 1,234,567.89`.
 */
export function formatMoney(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError('money must be a non-negative integer of poisha');
  }

  const digits = String(cents).padStart(3, '0');
  const major = digits.slice(0, -2);
  const minor = digits.slice(-2);

  return `${CURRENCY_LABEL} ${groupThousands(major)}.${minor}`;
}

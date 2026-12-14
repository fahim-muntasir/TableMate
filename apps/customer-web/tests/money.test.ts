import { describe, expect, it } from 'vitest';
import { formatMoney } from '../lib/format/money';

describe('formatMoney', () => {
  it('formats integer poisha without floating-point arithmetic', () => {
    expect(formatMoney(0)).toBe('BDT 0.00');
    expect(formatMoney(5)).toBe('BDT 0.05');
    expect(formatMoney(100)).toBe('BDT 1.00');
    expect(formatMoney(15_000)).toBe('BDT 150.00');
    expect(formatMoney(125_000)).toBe('BDT 1,250.00');
    expect(formatMoney(123_456_789)).toBe('BDT 1,234,567.89');
  });

  it('keeps the exact minor units for values a float would round badly', () => {
    expect(formatMoney(1_005)).toBe('BDT 10.05');
    expect(formatMoney(99_999_999)).toBe('BDT 999,999.99');
  });

  it('rejects negative and non-integer values', () => {
    expect(() => formatMoney(-1)).toThrow(RangeError);
    expect(() => formatMoney(10.5)).toThrow(RangeError);
    expect(() => formatMoney(Number.NaN)).toThrow(RangeError);
  });
});

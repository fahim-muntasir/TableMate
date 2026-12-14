import { describe, expect, it } from 'vitest';
import {
  ALLERGENS as contractAllergens,
  CART_MAX_ITEMS as contractCartMaxItems,
  CART_MAX_LINES as contractCartMaxLines,
  CURRENCY as contractCurrency,
  DIETARY_TAGS as contractDietaryTags,
  MENU_CATEGORIES as contractMenuCategories,
  MESSAGE_MAX_LENGTH,
  ORDER_STATUSES as contractOrderStatuses,
  PREFERENCE_TAGS as contractPreferenceTags,
  WEEKDAYS as contractWeekdays,
} from '@tablemate/contracts';
import { MAX_INPUT_LENGTH } from '../../../src/agent/runner.js';
import {
  ALLERGENS,
  CURRENCY,
  DIETARY_TAGS,
  MENU_CATEGORIES,
  ORDER_STATUSES,
  PREFERENCE_TAGS,
} from '../../../src/domain/types.js';
import { weekdaySchema } from '../../../src/domain/knowledge.js';
import {
  MAX_CART_ITEMS,
  MAX_CART_LINES,
} from '../../../src/services/cart.service.js';

describe('contract drift', () => {
  it('keeps menu categories aligned with the domain', () => {
    expect(contractMenuCategories).toEqual([...MENU_CATEGORIES]);
  });

  it('keeps dietary tags aligned with the domain', () => {
    expect(contractDietaryTags).toEqual([...DIETARY_TAGS]);
  });

  it('keeps allergens aligned with the domain', () => {
    expect(contractAllergens).toEqual([...ALLERGENS]);
  });

  it('keeps preference tags aligned with the domain', () => {
    expect(contractPreferenceTags).toEqual([...PREFERENCE_TAGS]);
  });

  it('keeps the currency aligned with the domain', () => {
    expect(contractCurrency).toBe(CURRENCY);
  });

  it('keeps weekdays aligned with the domain', () => {
    expect(contractWeekdays).toEqual([...weekdaySchema.options]);
  });

  it('keeps the message length limit aligned with the runner', () => {
    expect(MESSAGE_MAX_LENGTH).toBe(MAX_INPUT_LENGTH);
  });

  it('keeps cart limits aligned with the cart service', () => {
    expect(contractCartMaxLines).toBe(MAX_CART_LINES);
    expect(contractCartMaxItems).toBe(MAX_CART_ITEMS);
  });

  it('keeps order statuses aligned with the domain', () => {
    expect(contractOrderStatuses).toEqual([...ORDER_STATUSES]);
  });
});

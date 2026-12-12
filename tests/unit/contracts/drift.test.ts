import { describe, expect, it } from 'vitest';
import {
  ALLERGENS as contractAllergens,
  CURRENCY as contractCurrency,
  DIETARY_TAGS as contractDietaryTags,
  MENU_CATEGORIES as contractMenuCategories,
  PREFERENCE_TAGS as contractPreferenceTags,
  WEEKDAYS as contractWeekdays,
} from '@tablemate/contracts';
import {
  ALLERGENS,
  CURRENCY,
  DIETARY_TAGS,
  MENU_CATEGORIES,
  PREFERENCE_TAGS,
} from '../../../src/domain/types.js';
import { weekdaySchema } from '../../../src/domain/knowledge.js';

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
});

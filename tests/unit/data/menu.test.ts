import { describe, expect, it } from 'vitest';
import { MENU_ITEMS } from '../../../src/data/menu.js';
import {
  ALLERGENS,
  DIETARY_TAGS,
  MENU_CATEGORIES,
  menuItemSchema,
} from '../../../src/domain/types.js';

describe('mock menu data', () => {
  it('contains at least fifteen items', () => {
    expect(MENU_ITEMS.length).toBeGreaterThanOrEqual(15);
  });

  it('passes menu item validation for every record', () => {
    for (const item of MENU_ITEMS) {
      expect(menuItemSchema.safeParse(item).success).toBe(true);
    }
  });

  it('uses unique stable slug IDs', () => {
    const ids = MENU_ITEMS.map((item) => item.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(?:_[a-z0-9]+)*$/);
    }
  });

  it('uses non-negative integer BDT prices', () => {
    for (const item of MENU_ITEMS) {
      expect(Number.isInteger(item.priceCents)).toBe(true);
      expect(item.priceCents).toBeGreaterThanOrEqual(0);
      expect(item.currency).toBe('BDT');
    }
  });

  it('covers every menu category', () => {
    for (const category of MENU_CATEGORIES) {
      expect(MENU_ITEMS.some((item) => item.category === category)).toBe(true);
    }
  });

  it('covers every supported dietary tag', () => {
    for (const tag of DIETARY_TAGS) {
      expect(MENU_ITEMS.some((item) => item.dietaryTags.includes(tag))).toBe(
        true,
      );
    }
  });

  it('includes allergen data for at least one item', () => {
    expect(MENU_ITEMS.some((item) => item.allergens.length > 0)).toBe(true);
  });

  it('uses only supported allergen values', () => {
    for (const item of MENU_ITEMS) {
      for (const allergen of item.allergens) {
        expect(ALLERGENS).toContain(allergen);
      }
    }
  });

  it('includes vegetarian, chicken, beef, dessert, and drink options', () => {
    expect(MENU_ITEMS.some((item) => item.isVegetarian)).toBe(true);
    expect(
      MENU_ITEMS.some((item) => item.name.toLowerCase().includes('chicken')),
    ).toBe(true);
    expect(
      MENU_ITEMS.some((item) => item.name.toLowerCase().includes('beef')),
    ).toBe(true);
    expect(MENU_ITEMS.some((item) => item.category === 'desserts')).toBe(true);
    expect(MENU_ITEMS.some((item) => item.category === 'drinks')).toBe(true);
  });

  it('includes both spicy and non-spicy options', () => {
    expect(MENU_ITEMS.some((item) => item.isSpicy)).toBe(true);
    expect(MENU_ITEMS.some((item) => !item.isSpicy)).toBe(true);
  });

  it('keeps availability consistent with stock', () => {
    for (const item of MENU_ITEMS) {
      expect(item.isAvailable).toBe(item.stockQuantity > 0);
    }
  });

  it('keeps vegetarian and spicy flags consistent with tags', () => {
    for (const item of MENU_ITEMS) {
      expect(item.isVegetarian).toBe(
        item.dietaryTags.includes('vegetarian'),
      );
      expect(item.isSpicy).toBe(item.preferenceTags.includes('spicy'));
    }
  });

  it('includes an unavailable item and a high-stock item', () => {
    expect(MENU_ITEMS.some((item) => !item.isAvailable)).toBe(true);
    expect(MENU_ITEMS.some((item) => item.stockQuantity >= 50)).toBe(true);
  });

  it('freezes the menu and its nested arrays', () => {
    expect(Object.isFrozen(MENU_ITEMS)).toBe(true);

    for (const item of MENU_ITEMS) {
      expect(Object.isFrozen(item)).toBe(true);
      expect(Object.isFrozen(item.ingredients)).toBe(true);
      expect(Object.isFrozen(item.dietaryTags)).toBe(true);
      expect(Object.isFrozen(item.allergens)).toBe(true);
      expect(Object.isFrozen(item.preferenceTags)).toBe(true);
    }
  });
});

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
  PRESENTATION_MAX_BLOCKS as contractPresentationMaxBlocks,
  PRESENTATION_MAX_FOOD_CARDS as contractPresentationMaxFoodCards,
  PRESENTATION_MAX_REPLY_CHOICES as contractPresentationMaxReplyChoices,
  REPLY_CHOICE_LABEL_MAX_LENGTH as contractReplyChoiceLabelMaxLength,
  REPLY_CHOICE_MESSAGE_MAX_LENGTH as contractReplyChoiceMessageMaxLength,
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
import {
  PRESENTATION_MAX_BLOCKS,
  PRESENTATION_MAX_FOOD_CARDS,
  PRESENTATION_MAX_REPLY_CHOICES,
  REPLY_CHOICE_LABEL_MAX_LENGTH,
  REPLY_CHOICE_MESSAGE_MAX_LENGTH,
} from '../../../src/domain/presentation.js';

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

  it('keeps presentation limits aligned with the domain', () => {
    expect(contractPresentationMaxBlocks).toBe(PRESENTATION_MAX_BLOCKS);
    expect(contractPresentationMaxFoodCards).toBe(PRESENTATION_MAX_FOOD_CARDS);
    expect(contractPresentationMaxReplyChoices).toBe(
      PRESENTATION_MAX_REPLY_CHOICES,
    );
    expect(contractReplyChoiceLabelMaxLength).toBe(
      REPLY_CHOICE_LABEL_MAX_LENGTH,
    );
    expect(contractReplyChoiceMessageMaxLength).toBe(
      REPLY_CHOICE_MESSAGE_MAX_LENGTH,
    );
  });
});

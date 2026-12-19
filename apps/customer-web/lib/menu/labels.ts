import type {
  Allergen,
  DietaryTag,
  PreferenceTag,
} from '@tablemate/contracts';

export const DIETARY_TAG_LABELS: Readonly<Record<DietaryTag, string>> = {
  vegetarian: 'Vegetarian',
  vegan: 'Vegan',
  gluten_free: 'Gluten-free',
  dairy_free: 'Dairy-free',
  nut_free: 'Nut-free',
  halal: 'Halal',
};

export const PREFERENCE_TAG_LABELS: Readonly<Record<PreferenceTag, string>> = {
  spicy: 'Spicy',
  sweet: 'Sweet',
  light: 'Light',
  rich: 'Rich',
  high_protein: 'High protein',
};

export const ALLERGEN_LABELS: Readonly<Record<Allergen, string>> = {
  gluten: 'Gluten',
  milk: 'Milk',
  egg: 'Egg',
  peanut: 'Peanut',
  tree_nut: 'Tree nut',
  soy: 'Soy',
  fish: 'Fish',
  shellfish: 'Shellfish',
  sesame: 'Sesame',
};

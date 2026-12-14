import {
  MENU_CATEGORIES,
  type MenuCategory,
  type MenuItemDto,
} from '@tablemate/contracts';

export const MENU_CATEGORY_LABELS: Readonly<Record<MenuCategory, string>> = {
  starters: 'Starters',
  mains: 'Mains',
  desserts: 'Desserts',
  drinks: 'Drinks',
};

export interface MenuGroup {
  readonly id: MenuCategory;
  readonly label: string;
  readonly items: readonly MenuItemDto[];
}

/** Groups items in menu order and drops categories with no items. */
export function groupMenuItems(
  items: readonly MenuItemDto[],
): readonly MenuGroup[] {
  return MENU_CATEGORIES.map((id) => ({
    id,
    label: MENU_CATEGORY_LABELS[id],
    items: items.filter((item) => item.category === id),
  })).filter((group) => group.items.length > 0);
}

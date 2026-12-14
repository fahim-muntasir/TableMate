import type {
  MenuItemDto,
  MenuListData,
  RestaurantData,
} from '@tablemate/contracts';

export const restaurantFixture: RestaurantData = {
  id: 'tablemate_bistro',
  name: 'TableMate Bistro',
  description: 'Modern Bangladeshi comfort food, cooked to order.',
  introduction:
    'A family-friendly dining room in the heart of the city. We serve familiar dishes with fresh, local ingredients.',
  addressLine1: '12 Gulshan Avenue',
  addressLine2: null,
  city: 'Dhaka',
  postalCode: '1212',
  country: 'Bangladesh',
  phone: '+880 2 5550 1234',
  email: 'hello@tablematebistro.example',
  website: 'https://tablematebistro.example',
  timezone: 'Asia/Dhaka',
  openingHours: [
    { day: 'monday', opens: '11:00', closes: '22:30' },
    { day: 'tuesday', opens: '11:00', closes: '22:30' },
    { day: 'wednesday', opens: '11:00', closes: '22:30' },
    { day: 'thursday', opens: '11:00', closes: '22:30' },
    { day: 'friday', opens: '11:00', closes: '23:30' },
    { day: 'saturday', opens: '11:00', closes: '23:30' },
    { day: 'sunday', opens: '12:00', closes: '22:00' },
  ],
  generalInfo: 'Reservations are accepted by phone.',
};

export const samosaFixture: MenuItemDto = {
  id: 'vegetable_samosa',
  name: 'Vegetable Samosa',
  description: 'Crisp pastry filled with spiced potato and green peas.',
  category: 'starters',
  priceCents: 15_000,
  currency: 'BDT',
  isAvailable: true,
  isVegetarian: true,
  isSpicy: false,
  ingredients: ['potato', 'green peas', 'wheat flour', 'cumin'],
  dietaryTags: ['vegetarian', 'halal'],
  allergens: ['gluten'],
  preferenceTags: ['light'],
};

export const biryaniFixture: MenuItemDto = {
  id: 'chicken_biryani',
  name: 'Chicken Biryani',
  description: 'Fragrant basmati rice layered with marinated chicken.',
  category: 'mains',
  priceCents: 45_000,
  currency: 'BDT',
  isAvailable: true,
  isVegetarian: false,
  isSpicy: true,
  ingredients: ['basmati rice', 'chicken', 'yogurt', 'saffron'],
  dietaryTags: ['halal'],
  allergens: ['milk'],
  preferenceTags: ['rich', 'high_protein'],
};

export const kacchiFixture: MenuItemDto = {
  id: 'mutton_kacchi',
  name: 'Mutton Kacchi',
  description: 'Slow-cooked mutton and rice, served with borhani.',
  category: 'mains',
  priceCents: 55_000,
  currency: 'BDT',
  isAvailable: false,
  isVegetarian: false,
  isSpicy: true,
  ingredients: ['basmati rice', 'mutton', 'potato', 'ghee'],
  dietaryTags: ['halal'],
  allergens: [],
  preferenceTags: ['rich', 'high_protein'],
};

export const doiFixture: MenuItemDto = {
  id: 'mishti_doi',
  name: 'Mishti Doi',
  description: 'Slow-set sweet yogurt in a clay pot.',
  category: 'desserts',
  priceCents: 12_000,
  currency: 'BDT',
  isAvailable: true,
  isVegetarian: true,
  isSpicy: false,
  ingredients: ['milk', 'sugar', 'yogurt culture'],
  dietaryTags: ['vegetarian', 'gluten_free', 'halal'],
  allergens: ['milk'],
  preferenceTags: ['sweet'],
};

export const borhaniFixture: MenuItemDto = {
  id: 'borhani',
  name: 'Borhani',
  description: 'Chilled spiced yogurt drink.',
  category: 'drinks',
  priceCents: 8_000,
  currency: 'BDT',
  isAvailable: true,
  isVegetarian: true,
  isSpicy: false,
  ingredients: ['yogurt', 'mint', 'mustard', 'salt'],
  dietaryTags: ['vegetarian', 'gluten_free', 'halal'],
  allergens: ['milk'],
  preferenceTags: ['light'],
};

export const menuFixture: MenuListData = {
  items: [
    samosaFixture,
    biryaniFixture,
    kacchiFixture,
    doiFixture,
    borhaniFixture,
  ],
  count: 5,
  truncated: false,
};

import { z } from 'zod';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  createKnowledgeDocumentInputSchema,
  knowledgeCategoryInputSchema,
  knowledgeKeySchema,
  restaurantIdSchema,
  restaurantProfileFieldsSchema,
} from '../src/domain/knowledge.js';
import { createKnowledgeRepository } from '../src/repositories/knowledge.repository.js';
import { createRestaurantRepository } from '../src/repositories/restaurant.repository.js';

/**
 * Demo knowledge data for two independent restaurants. This module is separate
 * from agent prompts and production business logic. Seeding is idempotent:
 * restaurants and profiles are upserted by ID, and categories/documents by
 * their stable per-restaurant key.
 */

const seedDocumentSchema = createKnowledgeDocumentInputSchema
  .omit({ categoryId: true })
  .extend({ categoryKey: knowledgeKeySchema });

const seedRestaurantSchema = z
  .strictObject({
    id: restaurantIdSchema,
    profile: restaurantProfileFieldsSchema,
    categories: z.array(knowledgeCategoryInputSchema).min(1),
    documents: z.array(seedDocumentSchema).min(1),
  })
  .refine(
    (value) =>
      new Set(value.categories.map((category) => category.key)).size ===
      value.categories.length,
    { error: 'category keys must be unique within a restaurant' },
  )
  .refine(
    (value) =>
      new Set(value.documents.map((document) => document.key)).size ===
      value.documents.length,
    { error: 'document keys must be unique within a restaurant' },
  )
  .refine(
    (value) => {
      const categoryKeys = new Set(
        value.categories.map((category) => category.key),
      );
      return value.documents.every((document) =>
        categoryKeys.has(document.categoryKey),
      );
    },
    { error: 'every document categoryKey must exist in categories' },
  );

export type SeedRestaurant = z.infer<typeof seedRestaurantSchema>;
type SeedRestaurantInput = z.input<typeof seedRestaurantSchema>;

const RAW_SEED_RESTAURANTS: readonly SeedRestaurantInput[] = [
  {
    id: 'tablemate_bistro',
    profile: {
      name: 'TableMate Bistro',
      description:
        'A neighbourhood bistro serving Bangladeshi comfort food and continental favourites.',
      introduction:
        'TableMate Bistro opened in 2019 in Dhanmondi. The kitchen focuses on familiar Bangladeshi dishes alongside a small continental menu. The dining room seats 40 guests and is family-friendly.',
      addressLine1: 'House 12, Road 7',
      addressLine2: 'Dhanmondi',
      city: 'Dhaka',
      postalCode: '1205',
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
      generalInfo:
        'Family-friendly dining room with 40 seats. Reservations are accepted by phone. The restaurant is smoke-free and has step-free access at the main entrance.',
    },
    categories: [
      {
        key: 'policies',
        name: 'Restaurant Policies',
        description: 'Reservations, seating, and house rules.',
      },
      {
        key: 'food_preparation',
        name: 'Food Preparation',
        description: 'How dishes are prepared and handled in the kitchen.',
      },
      {
        key: 'ingredients_allergens',
        name: 'Ingredients and Allergens',
        description: 'Ingredient and allergen guidance for guests.',
      },
      {
        key: 'dietary',
        name: 'Dietary Information',
        description: 'Vegetarian, vegan, and dietary options.',
      },
      {
        key: 'faqs',
        name: 'FAQs',
        description: 'Answers to common guest questions.',
      },
      {
        key: 'delivery_takeaway',
        name: 'Delivery and Takeaway',
        description: 'Delivery area, fees, and takeaway terms.',
      },
      {
        key: 'cancellation_refunds',
        name: 'Cancellation and Refunds',
        description: 'Cancellation, refund, and order correction rules.',
      },
      {
        key: 'promotions',
        name: 'Promotions',
        description: 'Current offers and specials.',
      },
      {
        key: 'general',
        name: 'General Information',
        description: 'Background and general restaurant details.',
      },
    ],
    documents: [
      {
        key: 'reservation_and_seating_policy',
        categoryKey: 'policies',
        title: 'Reservation and seating policy',
        description: 'How reservations, walk-ins, and large groups are handled.',
        source: 'Front-of-house handbook',
        status: 'PUBLISHED',
        metadata: {
          source: 'front-of-house-handbook',
          reviewed: '2026-11-20',
          language: 'en',
        },
        content:
          'Reservations are accepted by phone during opening hours. A reserved table is held for 15 minutes past the booking time. After that, the table may be released to walk-in guests. Walk-ins are welcome whenever seating is available. Groups of eight or more should reserve at least 24 hours in advance so the kitchen can prepare. Tables are allocated for 90 minutes during peak lunch and dinner service. Outside food and drinks are not permitted. The restaurant is smoke-free.',
      },
      {
        key: 'food_preparation_standards',
        categoryKey: 'food_preparation',
        title: 'Food preparation standards',
        description: 'Kitchen preparation, halal sourcing, and cross-contact controls.',
        source: 'Kitchen operations manual',
        status: 'PUBLISHED',
        metadata: {
          source: 'kitchen-operations-manual',
          reviewed: '2026-11-18',
          language: 'en',
        },
        content:
          'Chicken and beef are sourced from halal suppliers and stored separately from vegetables. Vegetables are prepared on a dedicated station with separate boards and knives. Fried items use a dedicated fryer. Curries are cooked to order where possible, and reheated food is not held for service. The kitchen handles gluten, milk, egg, mustard, sesame, peanuts, tree nuts, fish, and shellfish. Shared equipment and cooking oil mean cross-contact cannot be excluded. Guests with allergies should speak to a manager before ordering.',
      },
      {
        key: 'allergen_guide',
        categoryKey: 'ingredients_allergens',
        title: 'Allergen guide',
        description: 'Common allergens in the menu and cross-contact warning.',
        source: 'Menu allergen sheet',
        status: 'PUBLISHED',
        metadata: {
          source: 'menu-allergen-sheet',
          reviewed: '2026-11-20',
          language: 'en',
        },
        content:
          'This allergen guide uses mock data for the TableMate demo. Common allergens in the kitchen include gluten, milk, egg, mustard, sesame, peanuts, tree nuts, fish, and shellfish. Beguni contains gram flour and is fried in shared oil. Chicken shashlik uses yogurt and may contain milk. Biryani may contain nuts depending on the garnish. Desserts often contain milk, egg, and gluten. Because dishes are prepared in a shared kitchen, the restaurant cannot guarantee an allergen-free meal. Guests with severe allergies should not rely on this guide and must speak with restaurant staff.',
      },
      {
        key: 'vegetarian_vegan_options',
        categoryKey: 'dietary',
        title: 'Vegetarian and vegan options',
        description: 'Plant-based choices and dairy considerations.',
        source: 'Menu team notes',
        status: 'PUBLISHED',
        metadata: {
          source: 'menu-team-notes',
          reviewed: '2026-11-15',
          language: 'en',
        },
        content:
          'Vegetarian starters include beguni and vegetable samosa. Main options include dal, mixed vegetable curry, and paneer butter masala. Beguni, dal, and mixed vegetable curry can be prepared vegan when the kitchen confirms no ghee or dairy is used. Paneer dishes contain milk. Some breads are brushed with butter or ghee. Fried vegetarian items share a fryer with non-vegetarian items, so the restaurant cannot promise a strictly vegetarian preparation environment. Ask a server for the current vegan preparation before ordering.',
      },
      {
        key: 'faq_hours_and_payment',
        categoryKey: 'faqs',
        title: 'FAQ: hours, payment, and access',
        description: 'Common questions about opening hours, payment, and accessibility.',
        source: 'Guest services FAQ',
        status: 'PUBLISHED',
        metadata: {
          source: 'guest-services-faq',
          reviewed: '2026-11-22',
          language: 'en',
        },
        content:
          'The restaurant opens at 11:00 Monday to Saturday and at 12:00 on Sunday. Last orders are 30 minutes before closing. Payment is accepted by cash, major debit and credit cards, and local mobile wallets at the table. The TableMate chat assistant does not take payment. The main entrance has step-free access, and an accessible washroom is available. High chairs are available on request. Parking is limited to street parking on Road 7.',
      },
      {
        key: 'delivery_and_takeaway',
        categoryKey: 'delivery_takeaway',
        title: 'Delivery and takeaway terms',
        description: 'Delivery radius, fees, and collection guidance.',
        source: 'Delivery operations sheet',
        status: 'PUBLISHED',
        metadata: {
          source: 'delivery-operations-sheet',
          reviewed: '2026-11-19',
          language: 'en',
        },
        content:
          'Delivery is available within 5 km of the Dhanmondi restaurant. Orders above BDT 800 are delivered free; smaller orders carry a BDT 60 delivery fee. Delivery runs from 12:00 to 21:30 daily, subject to weather and rider availability. Takeaway orders can be collected from the counter; please arrive within 20 minutes of the promised time. Fried items are packed with ventilation to reduce sogginess. The restaurant does not deliver outside the stated radius and does not accept cash on delivery for prepaid mobile-wallet orders.',
      },
      {
        key: 'cancellation_and_refund_policy',
        categoryKey: 'cancellation_refunds',
        title: 'Cancellation and refund policy',
        description: 'When orders can be cancelled and how refunds are handled.',
        source: 'Finance and service policy',
        status: 'PUBLISHED',
        metadata: {
          source: 'finance-service-policy',
          reviewed: '2026-11-12',
          language: 'en',
        },
        content:
          'Delivery and takeaway orders can be cancelled before the kitchen starts preparation. Once preparation has started, cancellation is not possible. If an order is missing an item or contains the wrong item, contact the restaurant within 30 minutes of delivery or collection. The restaurant will replace the item or refund its value after verification. Refunds for card and mobile-wallet payments are returned to the original payment method within five business days. Dine-in orders cannot be refunded after the meal is served. The TableMate chat assistant cannot issue refunds.',
      },
      {
        key: 'weekday_lunch_offer',
        categoryKey: 'promotions',
        title: 'Weekday lunch offer',
        description: 'Current weekday dine-in promotion.',
        source: 'Marketing calendar',
        status: 'PUBLISHED',
        metadata: {
          source: 'marketing-calendar',
          validFrom: '2026-11-01',
          validUntil: '2026-12-31',
          language: 'en',
        },
        content:
          'From Monday to Friday between 12:00 and 15:00, guests who order any main course receive one regular soft drink at no charge. The offer is dine-in only and cannot be combined with other promotions. One drink is provided per main course, up to four drinks per table. The offer excludes public holidays and is subject to availability. Staff will apply the discount at the table; the TableMate chat assistant cannot apply or guarantee promotions.',
      },
      {
        key: 'about_tablemate_bistro',
        categoryKey: 'general',
        title: 'About TableMate Bistro',
        description: 'Background, cuisine, and dining-room details.',
        source: 'Restaurant profile',
        status: 'PUBLISHED',
        metadata: {
          source: 'restaurant-profile',
          reviewed: '2026-11-10',
          language: 'en',
        },
        content:
          'TableMate Bistro is a fictional neighbourhood restaurant in Dhanmondi, Dhaka. It serves Bangladeshi comfort food, biryani, curries, grilled starters, and a small selection of continental dishes. The kitchen emphasizes freshly prepared food and clear allergen communication. The dining room has 40 seats, including two family tables. The restaurant is a learning-project setting: menu, prices, and availability shown in the TableMate application are mock data.',
      },
      {
        key: 'spice_and_dietary_notes',
        categoryKey: 'dietary',
        title: 'Spice levels and dietary notes',
        description: 'How spice levels work and what the kitchen can adjust.',
        source: 'Kitchen service notes',
        status: 'PUBLISHED',
        metadata: {
          source: 'kitchen-service-notes',
          reviewed: '2026-11-16',
          language: 'en',
        },
        content:
          'Most curries are prepared medium-hot. Guests can request mild or extra-hot adjustments for curries and grilled items, but the kitchen cannot guarantee a completely mild result because some sauces are prepared in batches. Yogurt, coconut milk, and lemon are used to balance heat. The restaurant does not provide medical or nutritional guarantees. Guests managing a medical condition or severe allergy should consult staff and a qualified professional rather than relying on the chat assistant.',
      },
    ],
  },
  {
    id: 'spice_garden',
    profile: {
      name: 'Spice Garden',
      description:
        'A North Indian and Mughlai restaurant with tandoor specialities and family platters.',
      introduction:
        'Spice Garden is a fictional restaurant in Gulshan 2, Dhaka. It specializes in North Indian and Mughlai cooking, with a charcoal tandoor, slow-cooked curries, and family-style platters. The dining room seats 60 guests across two sections.',
      addressLine1: 'Plot 45, Gulshan Avenue',
      addressLine2: 'Gulshan 2',
      city: 'Dhaka',
      postalCode: '1212',
      country: 'Bangladesh',
      phone: '+880 2 5566 7788',
      email: 'care@spicegarden.example',
      website: 'https://spicegarden.example',
      timezone: 'Asia/Dhaka',
      openingHours: [
        { day: 'tuesday', opens: '12:00', closes: '23:00' },
        { day: 'wednesday', opens: '12:00', closes: '23:00' },
        { day: 'thursday', opens: '12:00', closes: '23:00' },
        { day: 'friday', opens: '12:00', closes: '23:30' },
        { day: 'saturday', opens: '12:00', closes: '23:30' },
        { day: 'sunday', opens: '12:00', closes: '22:30' },
      ],
      generalInfo:
        'Halal kitchen with a charcoal tandoor. The restaurant is closed on Mondays. There are family sections and limited valet parking on Friday and Saturday evenings. Outside food is not permitted.',
    },
    categories: [
      {
        key: 'policies',
        name: 'House Policies',
        description: 'Dining-room rules and reservation terms.',
      },
      {
        key: 'food_preparation',
        name: 'Kitchen and Preparation',
        description: 'Tandoor, marinade, and kitchen handling information.',
      },
      {
        key: 'ingredients_allergens',
        name: 'Allergens and Ingredients',
        description: 'Allergen guidance and ingredient notes.',
      },
      {
        key: 'dietary',
        name: 'Dietary Options',
        description: 'Vegetarian, vegan, Jain, and spice-level guidance.',
      },
      {
        key: 'faqs',
        name: 'Guest FAQs',
        description: 'Common questions about visiting Spice Garden.',
      },
      {
        key: 'delivery_takeaway',
        name: 'Delivery and Takeaway',
        description: 'Delivery zone, minimum order, and collection terms.',
      },
      {
        key: 'cancellation_refunds',
        name: 'Cancellations and Refunds',
        description: 'Cancellation windows and refund handling.',
      },
      {
        key: 'promotions',
        name: 'Offers',
        description: 'Family platters and seasonal offers.',
      },
      {
        key: 'general',
        name: 'About Us',
        description: 'Restaurant background and general details.',
      },
    ],
    documents: [
      {
        key: 'house_dining_policy',
        categoryKey: 'policies',
        title: 'House dining policy',
        description: 'Reservations, table timing, and dining-room rules.',
        source: 'Spice Garden guest policy',
        status: 'PUBLISHED',
        metadata: {
          source: 'guest-policy',
          reviewed: '2026-11-21',
          language: 'en',
        },
        content:
          'Spice Garden accepts reservations by phone and holds each table for 20 minutes. Tables are reserved for two hours on Friday and Saturday evenings and for 90 minutes on other days. Children are welcome, and high chairs are available. Smart-casual dress is recommended but not required. Outside food and drinks are not permitted. The restaurant is closed on Mondays. Large parties of ten or more should book at least 48 hours ahead and may be asked for a set menu.',
      },
      {
        key: 'tandoor_preparation',
        categoryKey: 'food_preparation',
        title: 'Tandoor and kitchen preparation',
        description: 'Charcoal tandoor, marinades, and separate vegetarian skewers.',
        source: 'Spice Garden kitchen manual',
        status: 'PUBLISHED',
        metadata: {
          source: 'kitchen-manual',
          reviewed: '2026-11-17',
          language: 'en',
        },
        content:
          'The tandoor is fired with charcoal and reaches high heat for naan, kebabs, and tandoori chicken. Meat is marinated overnight in yogurt and spices. Vegetarian skewers are prepared on separate skewers, but they use the same tandoor and shared utensils. Curries are cooked in batches and finished to order. The kitchen handles gluten, milk, egg, mustard, sesame, peanuts, tree nuts, and shellfish. Cross-contact is possible. Guests with allergies must speak to the kitchen manager before ordering.',
      },
      {
        key: 'allergen_information',
        categoryKey: 'ingredients_allergens',
        title: 'Allergen information',
        description: 'Mock allergen data and cross-contact guidance.',
        source: 'Spice Garden allergen sheet',
        status: 'PUBLISHED',
        metadata: {
          source: 'allergen-sheet',
          reviewed: '2026-11-21',
          language: 'en',
        },
        content:
          'This allergen information uses mock data for the TableMate demo. Naan and most breads contain gluten. Yogurt marinades and cream-based curries contain milk. Some kebabs use egg as a binder. Mustard oil and sesame appear in several dishes. Peanuts and tree nuts may be used in chutneys and garnishes. Shellfish is not a core ingredient, but the kitchen cannot guarantee an allergen-free environment. Guests with severe allergies should not rely on this sheet and must consult restaurant staff.',
      },
      {
        key: 'jain_and_vegan_guidance',
        categoryKey: 'dietary',
        title: 'Jain and vegan guidance',
        description: 'Vegetarian, vegan, and no-onion-no-garlic options.',
        source: 'Spice Garden menu team',
        status: 'PUBLISHED',
        metadata: {
          source: 'menu-team',
          reviewed: '2026-11-14',
          language: 'en',
        },
        content:
          'Vegetarian dishes include paneer tikka, dal makhani, chana masala, and vegetable biryani. Paneer and dal makhani contain milk. Chana masala and some vegetable dishes can be prepared vegan on request, but the kitchen must confirm that no ghee or cream is used. Jain-style preparations without onion and garlic are available for selected curries with advance notice. Tandoor breads may be brushed with butter. Shared equipment means the kitchen cannot guarantee a strictly vegan or Jain environment.',
      },
      {
        key: 'guest_faqs',
        categoryKey: 'faqs',
        title: 'Guest FAQs',
        description: 'Parking, dress code, large parties, and payment.',
        source: 'Spice Garden front desk',
        status: 'PUBLISHED',
        metadata: {
          source: 'front-desk-faq',
          reviewed: '2026-11-23',
          language: 'en',
        },
        content:
          'Spice Garden is closed on Mondays. On other days it opens at 12:00; last orders are 30 minutes before closing. Payment is accepted by cash, major cards, and local mobile wallets. The TableMate chat assistant cannot take payment or reserve a table. Limited valet parking is available on Friday and Saturday evenings; otherwise use nearby public parking. The restaurant has a family section and step-free access at the main entrance. For parties of ten or more, call the restaurant directly.',
      },
      {
        key: 'delivery_and_takeaway_terms',
        categoryKey: 'delivery_takeaway',
        title: 'Delivery and takeaway terms',
        description: 'Delivery zone, minimum order, and collection rules.',
        source: 'Spice Garden delivery desk',
        status: 'PUBLISHED',
        metadata: {
          source: 'delivery-desk',
          reviewed: '2026-11-18',
          language: 'en',
        },
        content:
          'Delivery is available within 8 km of Gulshan 2. The minimum delivery order is BDT 1,000, and a BDT 80 fee applies to orders below BDT 1,500. Delivery runs from 12:30 to 22:30 Tuesday to Sunday and is not available on Mondays. Tandoor items travel best in insulated bags; naan may soften during transit. Takeaway orders should be collected within 25 minutes. The restaurant does not deliver to areas outside the stated zone and does not accept cash on delivery for prepaid wallet orders.',
      },
      {
        key: 'cancellation_and_refund_terms',
        categoryKey: 'cancellation_refunds',
        title: 'Cancellation and refund terms',
        description: 'Cancellation windows for delivery, takeaway, and large orders.',
        source: 'Spice Garden service policy',
        status: 'PUBLISHED',
        metadata: {
          source: 'service-policy',
          reviewed: '2026-11-13',
          language: 'en',
        },
        content:
          'Delivery and takeaway orders can be cancelled before preparation begins. Large catering-style orders require two hours notice for cancellation. If an item is missing or incorrect, contact the restaurant within 30 minutes of delivery or collection; the restaurant will replace it or refund its value after verification. Card and mobile-wallet refunds return to the original payment method within five business days. Dine-in meals are not refundable after service. The TableMate chat assistant cannot cancel orders or issue refunds.',
      },
      {
        key: 'family_feast_promotion',
        categoryKey: 'promotions',
        title: 'Family feast platter',
        description: 'Current family-style dine-in offer.',
        source: 'Spice Garden marketing',
        status: 'PUBLISHED',
        metadata: {
          source: 'marketing',
          validFrom: '2026-11-01',
          validUntil: '2026-12-31',
          language: 'en',
        },
        content:
          'The Family Feast Platter serves four and includes tandoori chicken, seekh kebab, paneer tikka, dal makhani, vegetable biryani, naan, and raita. It is available Tuesday to Thursday from 18:00 to 22:00 for dine-in only. The platter cannot be combined with the weekday lunch offer. Please mention any allergies when ordering. The TableMate chat assistant cannot apply the promotion or guarantee availability; restaurant staff confirm the final price and contents.',
      },
      {
        key: 'about_spice_garden',
        categoryKey: 'general',
        title: 'About Spice Garden',
        description: 'Cuisine, history, and dining-room details.',
        source: 'Spice Garden profile',
        status: 'PUBLISHED',
        metadata: {
          source: 'restaurant-profile',
          reviewed: '2026-11-09',
          language: 'en',
        },
        content:
          'Spice Garden is a fictional North Indian and Mughlai restaurant in Gulshan 2, Dhaka. It is known for charcoal tandoor cooking, slow-cooked curries, and family platters. The dining room seats 60 guests in two sections, with a separate family area. The kitchen is halal and prepares food to order where possible. Menu, prices, and availability shown in the TableMate application are mock data for a learning project.',
      },
      {
        key: 'spice_levels_and_modifications',
        categoryKey: 'dietary',
        title: 'Spice levels and modifications',
        description: 'How heat levels are described and what can be adjusted.',
        source: 'Spice Garden kitchen notes',
        status: 'PUBLISHED',
        metadata: {
          source: 'kitchen-notes',
          reviewed: '2026-11-15',
          language: 'en',
        },
        content:
          'Spice Garden describes dishes as mild, medium, or hot. Tandoori chicken and seekh kebab are medium by default. Curries can often be adjusted to mild or hot, but batch-cooked bases limit how much the kitchen can change. Raita and cucumber salad are served to cool the palate. The restaurant does not make medical or nutritional claims and cannot guarantee a reaction-free meal. Guests with allergies or medical conditions should speak with staff before ordering.',
      },
    ],
  },
];

export const SEED_RESTAURANTS: readonly SeedRestaurant[] =
  seedRestaurantSchema.array().min(2).parse(RAW_SEED_RESTAURANTS);

export interface SeedCounts {
  readonly restaurants: number;
  readonly categories: number;
  readonly documents: number;
}

/**
 * Upserts the demo data. Running this repeatedly updates existing rows instead
 * of creating duplicates. It does not delete documents added outside the seed.
 */
export async function seedDatabase(
  prisma: PrismaClient,
): Promise<SeedCounts> {
  const restaurantRepository = createRestaurantRepository(prisma);
  const knowledgeRepository = createKnowledgeRepository(prisma);

  let categories = 0;
  let documents = 0;

  for (const restaurant of SEED_RESTAURANTS) {
    await restaurantRepository.upsertWithProfile({
      id: restaurant.id,
      profile: restaurant.profile,
    });

    const categoryIds = new Map<string, string>();
    for (const category of restaurant.categories) {
      const stored = await knowledgeRepository.upsertCategory({
        restaurantId: restaurant.id,
        key: category.key,
        name: category.name,
        description: category.description,
      });
      categoryIds.set(category.key, stored.id);
      categories += 1;
    }

    for (const document of restaurant.documents) {
      const categoryId = categoryIds.get(document.categoryKey);
      if (categoryId === undefined) {
        throw new Error('Seed document references an unknown category.');
      }

      const { categoryKey: _categoryKey, ...fields } = document;
      await knowledgeRepository.upsertDocument({
        restaurantId: restaurant.id,
        categoryId,
        ...fields,
      });
      documents += 1;
    }
  }

  return {
    restaurants: SEED_RESTAURANTS.length,
    categories,
    documents,
  };
}

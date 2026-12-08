import { describe, expect, it } from 'vitest';
import {
  SEED_RESTAURANTS,
  seedDatabase,
} from '../../../prisma/seed-data.js';
import { useTestDatabase } from '../../helpers/database.js';

const testDatabase = useTestDatabase();

const expectedCategories = SEED_RESTAURANTS.reduce(
  (total, restaurant) => total + restaurant.categories.length,
  0,
);
const expectedDocuments = SEED_RESTAURANTS.reduce(
  (total, restaurant) => total + restaurant.documents.length,
  0,
);

function prisma() {
  return testDatabase.database.prisma;
}

// Seeding twice per test makes many sequential round trips to the remote
// PostgreSQL instance, so the suite needs more than the default timeout.
describe('Knowledge seed data', { timeout: 60_000 }, () => {
  it('seeds two independent restaurants with profiles, categories, and documents', async () => {
    const counts = await seedDatabase(prisma());

    expect(counts).toEqual({
      restaurants: SEED_RESTAURANTS.length,
      categories: expectedCategories,
      documents: expectedDocuments,
    });

    const restaurants = await prisma().restaurant.findMany({
      include: { profile: true },
      orderBy: { id: 'asc' },
    });
    expect(restaurants.map((restaurant) => restaurant.id)).toEqual([
      'spice_garden',
      'tablemate_bistro',
    ]);
    expect(restaurants.map((restaurant) => restaurant.profile?.name)).toEqual([
      'Spice Garden',
      'TableMate Bistro',
    ]);

    const bistro = restaurants.find(
      (restaurant) => restaurant.id === 'tablemate_bistro',
    );
    const garden = restaurants.find(
      (restaurant) => restaurant.id === 'spice_garden',
    );
    expect(bistro?.profile?.phone).not.toBe(garden?.profile?.phone);
    expect(bistro?.profile?.openingHours).not.toEqual(
      garden?.profile?.openingHours,
    );

    const categoryCount = await prisma().knowledgeCategory.count();
    const documentCount = await prisma().knowledgeDocument.count();
    expect(categoryCount).toBe(expectedCategories);
    expect(documentCount).toBe(expectedDocuments);

    const documents = await prisma().knowledgeDocument.findMany({
      select: { restaurantId: true, key: true, categoryId: true },
    });
    const perRestaurantKeys = new Map<string, Set<string>>();
    for (const document of documents) {
      const keys = perRestaurantKeys.get(document.restaurantId) ?? new Set();
      expect(keys.has(document.key)).toBe(false);
      keys.add(document.key);
      perRestaurantKeys.set(document.restaurantId, keys);
    }

    const categories = await prisma().knowledgeCategory.findMany({
      select: { id: true, restaurantId: true },
    });
    const categoryOwners = new Map(
      categories.map((category) => [category.id, category.restaurantId]),
    );
    for (const document of documents) {
      expect(categoryOwners.get(document.categoryId)).toBe(
        document.restaurantId,
      );
    }
  });

  it('is repeatable without creating duplicates', async () => {
    const first = await seedDatabase(prisma());
    const firstDocuments = await prisma().knowledgeDocument.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, restaurantId: true, key: true, title: true },
    });
    const firstCategories = await prisma().knowledgeCategory.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, restaurantId: true, key: true },
    });

    const second = await seedDatabase(prisma());
    const secondDocuments = await prisma().knowledgeDocument.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, restaurantId: true, key: true, title: true },
    });
    const secondCategories = await prisma().knowledgeCategory.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, restaurantId: true, key: true },
    });

    expect(second).toEqual(first);
    expect(secondDocuments).toEqual(firstDocuments);
    expect(secondCategories).toEqual(firstCategories);
  });

  it('restores a modified seeded document on the next run', async () => {
    await seedDatabase(prisma());
    const document = await prisma().knowledgeDocument.findFirstOrThrow({
      where: { restaurantId: 'tablemate_bistro', key: 'allergen_guide' },
    });

    await prisma().knowledgeDocument.update({
      where: { id: document.id },
      data: { title: 'Tampered title', content: 'Tampered content.' },
    });

    await seedDatabase(prisma());
    const restored = await prisma().knowledgeDocument.findUniqueOrThrow({
      where: { id: document.id },
    });

    expect(restored.title).toBe('Allergen guide');
    expect(restored.content).toBe(document.content);
  });

  it('does not delete documents added outside the seed', async () => {
    await seedDatabase(prisma());
    const category = await prisma().knowledgeCategory.findFirstOrThrow({
      where: { restaurantId: 'tablemate_bistro', key: 'faqs' },
    });

    await prisma().knowledgeDocument.create({
      data: {
        restaurantId: 'tablemate_bistro',
        categoryId: category.id,
        key: 'manual_note',
        title: 'Manual note',
        content: 'Added by an operator, not by the seed.',
      },
    });

    await seedDatabase(prisma());

    await expect(
      prisma().knowledgeDocument.count({
        where: { restaurantId: 'tablemate_bistro', key: 'manual_note' },
      }),
    ).resolves.toBe(1);
  });

  it('keeps the same stable IDs across runs', async () => {
    await seedDatabase(prisma());
    const first = await prisma().knowledgeDocument.findFirstOrThrow({
      where: { restaurantId: 'spice_garden', key: 'guest_faqs' },
      select: { id: true },
    });

    await seedDatabase(prisma());
    const second = await prisma().knowledgeDocument.findFirstOrThrow({
      where: { restaurantId: 'spice_garden', key: 'guest_faqs' },
      select: { id: true },
    });

    expect(second.id).toBe(first.id);
  });
});

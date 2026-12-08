import { describe, expect, it } from 'vitest';
import {
  DatabaseError,
  UniqueConstraintError,
} from '../../../src/db/errors.js';
import { DomainError } from '../../../src/domain/errors.js';
import type { CreateKnowledgeDocumentInput } from '../../../src/domain/knowledge.js';
import { createKnowledgeRepository } from '../../../src/repositories/knowledge.repository.js';
import { createRestaurantRepository } from '../../../src/repositories/restaurant.repository.js';
import { createKnowledgeService } from '../../../src/services/knowledge.service.js';
import { createRestaurantService } from '../../../src/services/restaurant.service.js';
import { useTestDatabase } from '../../helpers/database.js';

const testDatabase = useTestDatabase();

const BISTRO = 'tablemate_bistro';
const GARDEN = 'spice_garden';

function createHarness() {
  const restaurantRepository = createRestaurantRepository(
    testDatabase.database.prisma,
  );
  const knowledgeRepository = createKnowledgeRepository(
    testDatabase.database.prisma,
  );

  return {
    restaurantRepository,
    knowledgeRepository,
    restaurantService: createRestaurantService({
      repository: restaurantRepository,
    }),
    knowledgeService: createKnowledgeService({
      restaurantRepository,
      knowledgeRepository,
    }),
  };
}

function documentInput(
  categoryId: string,
  overrides: Partial<CreateKnowledgeDocumentInput> = {},
): CreateKnowledgeDocumentInput {
  return {
    key: 'allergen_guide',
    categoryId,
    title: 'Allergen guide',
    content: 'Mock allergen data for the demo.',
    description: 'Allergen guidance.',
    source: 'Menu allergen sheet',
    metadata: { language: 'en', reviewed: '2026-12-01' },
    status: 'PUBLISHED',
    ...overrides,
  };
}

async function expectDomainError(
  operation: Promise<unknown>,
  code: string,
): Promise<void> {
  await expect(operation).rejects.toBeInstanceOf(DomainError);
  await operation.catch((error: unknown) => {
    expect(error).toMatchObject({ code });
  });
}

async function seedRestaurants() {
  const harness = createHarness();
  const bistro = await harness.restaurantService.createRestaurant({
    id: BISTRO,
    profile: {
      name: 'TableMate Bistro',
      city: 'Dhaka',
      timezone: 'Asia/Dhaka',
      openingHours: [{ day: 'monday', opens: '11:00', closes: '22:30' }],
    },
  });
  const garden = await harness.restaurantService.createRestaurant({
    id: GARDEN,
    profile: {
      name: 'Spice Garden',
      city: 'Dhaka',
      timezone: 'Asia/Dhaka',
      openingHours: [{ day: 'tuesday', opens: '12:00', closes: '23:00' }],
    },
  });
  const bistroPolicies = await harness.knowledgeRepository.upsertCategory({
    restaurantId: BISTRO,
    key: 'policies',
    name: 'Policies',
  });
  const bistroFaqs = await harness.knowledgeRepository.upsertCategory({
    restaurantId: BISTRO,
    key: 'faqs',
    name: 'FAQs',
  });
  const gardenPolicies = await harness.knowledgeRepository.upsertCategory({
    restaurantId: GARDEN,
    key: 'policies',
    name: 'Policies',
  });

  return {
    ...harness,
    bistro,
    garden,
    bistroPolicies,
    bistroFaqs,
    gardenPolicies,
  };
}

describe('PostgreSQL knowledge management', () => {
  it('creates a restaurant and retrieves its profile', async () => {
    const { restaurantService } = createHarness();

    const created = await restaurantService.createRestaurant({
      id: BISTRO,
      profile: {
        name: 'TableMate Bistro',
        description: 'A neighbourhood bistro.',
        addressLine1: 'House 12, Road 7',
        city: 'Dhaka',
        country: 'Bangladesh',
        phone: '+880 2 5550 1234',
        email: 'hello@tablematebistro.example',
        website: 'https://tablematebistro.example',
        timezone: 'Asia/Dhaka',
        openingHours: [
          { day: 'monday', opens: '11:00', closes: '22:30' },
          { day: 'friday', opens: '11:00', closes: '23:30' },
        ],
        generalInfo: 'Family-friendly dining room.',
      },
    });

    expect(created).toMatchObject({
      restaurantId: BISTRO,
      name: 'TableMate Bistro',
      city: 'Dhaka',
    });
    expect(created.openingHours).toHaveLength(2);

    await expect(restaurantService.getProfile(BISTRO)).resolves.toMatchObject({
      restaurantId: BISTRO,
      name: 'TableMate Bistro',
      openingHours: [
        { day: 'monday', opens: '11:00', closes: '22:30' },
        { day: 'friday', opens: '11:00', closes: '23:30' },
      ],
    });
  });

  it('updates a profile and persists the change', async () => {
    const { restaurantService } = await seedRestaurants();

    const updated = await restaurantService.updateProfile(BISTRO, {
      phone: '+880 2 9999 0000',
      openingHours: [{ day: 'sunday', opens: '12:00', closes: '21:00' }],
    });

    expect(updated.phone).toBe('+880 2 9999 0000');
    expect(updated.name).toBe('TableMate Bistro');
    expect(updated.openingHours).toEqual([
      { day: 'sunday', opens: '12:00', closes: '21:00' },
    ]);

    await expect(restaurantService.getProfile(BISTRO)).resolves.toMatchObject({
      phone: '+880 2 9999 0000',
      openingHours: [{ day: 'sunday', opens: '12:00', closes: '21:00' }],
    });
  });

  it('creates, retrieves, updates, and deletes a document', async () => {
    const { knowledgeService, bistroPolicies, bistroFaqs } =
      await seedRestaurants();

    const created = await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id),
    );
    expect(created).toMatchObject({
      restaurantId: BISTRO,
      categoryId: bistroPolicies.id,
      key: 'allergen_guide',
      status: 'PUBLISHED',
      metadata: { language: 'en', reviewed: '2026-12-01' },
    });

    await expect(
      knowledgeService.getDocument(BISTRO, created.id),
    ).resolves.toMatchObject({ id: created.id, title: 'Allergen guide' });

    const updated = await knowledgeService.updateDocument(BISTRO, created.id, {
      title: 'Updated allergen guide',
      content: 'Updated mock content.',
      status: 'ARCHIVED',
      categoryId: bistroFaqs.id,
      metadata: { language: 'en', reviewed: '2026-12-02' },
    });
    expect(updated).toMatchObject({
      title: 'Updated allergen guide',
      content: 'Updated mock content.',
      status: 'ARCHIVED',
      categoryId: bistroFaqs.id,
      metadata: { language: 'en', reviewed: '2026-12-02' },
    });

    await expect(
      knowledgeService.deleteDocument(BISTRO, created.id),
    ).resolves.toBeUndefined();
    await expectDomainError(
      knowledgeService.getDocument(BISTRO, created.id),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
  });

  it('lists documents and filters by category and status within one restaurant', async () => {
    const { knowledgeService, bistroPolicies, bistroFaqs, gardenPolicies } =
      await seedRestaurants();
    await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id, {
        key: 'policy_one',
        status: 'PUBLISHED',
      }),
    );
    await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id, {
        key: 'policy_two',
        status: 'DRAFT',
      }),
    );
    await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroFaqs.id, { key: 'faq_one', status: 'PUBLISHED' }),
    );
    await knowledgeService.createDocument(
      GARDEN,
      documentInput(gardenPolicies.id, { key: 'garden_policy' }),
    );

    const all = await knowledgeService.listDocuments(BISTRO);
    expect(all.total).toBe(3);
    expect(all.documents.every((document) => document.restaurantId === BISTRO)).toBe(
      true,
    );

    const policies = await knowledgeService.listDocuments(BISTRO, {
      categoryId: bistroPolicies.id,
    });
    expect(policies.total).toBe(2);
    expect(policies.documents.map((document) => document.key).sort()).toEqual([
      'policy_one',
      'policy_two',
    ]);

    const published = await knowledgeService.listDocuments(BISTRO, {
      status: 'PUBLISHED',
    });
    expect(published.total).toBe(2);

    const page = await knowledgeService.listDocuments(BISTRO, {
      limit: 1,
      offset: 1,
    });
    expect(page.total).toBe(3);
    expect(page.documents).toHaveLength(1);
  });

  it('reports missing restaurants, profiles, categories, and documents', async () => {
    const { restaurantService, knowledgeService, knowledgeRepository } =
      await seedRestaurants();

    await expectDomainError(
      restaurantService.getProfile('missing_restaurant'),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      knowledgeService.listCategories('missing_restaurant'),
      'RESTAURANT_NOT_FOUND',
    );

    await testDatabase.database.prisma.restaurant.create({
      data: { id: 'profileless_restaurant' },
    });
    await expectDomainError(
      restaurantService.getProfile('profileless_restaurant'),
      'RESTAURANT_PROFILE_NOT_FOUND',
    );

    await expectDomainError(
      knowledgeService.createDocument(
        BISTRO,
        documentInput('missing_category'),
      ),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    await expectDomainError(
      knowledgeService.listDocuments(BISTRO, { categoryId: 'missing_category' }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    await expectDomainError(
      knowledgeService.getDocument(BISTRO, 'missing_document'),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expect(
      knowledgeRepository.findCategory(BISTRO, 'missing_category'),
    ).resolves.toBeNull();
  });

  it('treats another restaurant document as not found for read, update, and delete', async () => {
    const { knowledgeService, bistroPolicies } = await seedRestaurants();
    const created = await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id),
    );

    await expectDomainError(
      knowledgeService.getDocument(GARDEN, created.id),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expectDomainError(
      knowledgeService.updateDocument(GARDEN, created.id, {
        title: 'Hijacked',
      }),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expectDomainError(
      knowledgeService.deleteDocument(GARDEN, created.id),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );

    await expect(
      knowledgeService.getDocument(BISTRO, created.id),
    ).resolves.toMatchObject({ title: 'Allergen guide' });
  });

  it('rejects a category from another restaurant at service and database level', async () => {
    const { knowledgeService, knowledgeRepository, bistroPolicies, gardenPolicies } =
      await seedRestaurants();

    await expectDomainError(
      knowledgeService.createDocument(
        BISTRO,
        documentInput(gardenPolicies.id),
      ),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );

    await expect(
      knowledgeRepository.createDocument({
        restaurantId: BISTRO,
        categoryId: gardenPolicies.id,
        key: 'cross_tenant_document',
        title: 'Cross tenant',
        content: 'Should be rejected by the composite foreign key.',
      }),
    ).rejects.toBeInstanceOf(DatabaseError);

    const count = await testDatabase.database.prisma.knowledgeDocument.count({
      where: { restaurantId: BISTRO },
    });
    expect(count).toBe(0);

    const created = await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id),
    );
    await expectDomainError(
      knowledgeService.updateDocument(BISTRO, created.id, {
        categoryId: gardenPolicies.id,
      }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
  });

  it('enforces unique document keys per restaurant', async () => {
    const { knowledgeService, knowledgeRepository, bistroPolicies, bistroFaqs } =
      await seedRestaurants();
    await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id),
    );

    await expectDomainError(
      knowledgeService.createDocument(
        BISTRO,
        documentInput(bistroFaqs.id),
      ),
      'KNOWLEDGE_DOCUMENT_ALREADY_EXISTS',
    );

    await expect(
      knowledgeRepository.createDocument({
        restaurantId: BISTRO,
        categoryId: bistroFaqs.id,
        key: 'allergen_guide',
        title: 'Duplicate',
        content: 'Duplicate key.',
      }),
    ).rejects.toBeInstanceOf(UniqueConstraintError);
  });

  it('cascades profile, categories, and documents when a restaurant is deleted', async () => {
    const { knowledgeService, bistroPolicies } = await seedRestaurants();
    await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id),
    );

    await testDatabase.database.prisma.restaurant.delete({
      where: { id: BISTRO },
    });

    const [profiles, categories, documents] = await Promise.all([
      testDatabase.database.prisma.restaurantProfile.count({
        where: { restaurantId: BISTRO },
      }),
      testDatabase.database.prisma.knowledgeCategory.count({
        where: { restaurantId: BISTRO },
      }),
      testDatabase.database.prisma.knowledgeDocument.count({
        where: { restaurantId: BISTRO },
      }),
    ]);
    expect({ profiles, categories, documents }).toEqual({
      profiles: 0,
      categories: 0,
      documents: 0,
    });

    await expect(
      testDatabase.database.prisma.restaurant.count({ where: { id: GARDEN } }),
    ).resolves.toBe(1);
  });

  it('cascades documents when a category is deleted', async () => {
    const { knowledgeService, bistroPolicies } = await seedRestaurants();
    await knowledgeService.createDocument(
      BISTRO,
      documentInput(bistroPolicies.id),
    );

    await testDatabase.database.prisma.knowledgeCategory.delete({
      where: { id: bistroPolicies.id },
    });

    await expect(
      testDatabase.database.prisma.knowledgeDocument.count({
        where: { categoryId: bistroPolicies.id },
      }),
    ).resolves.toBe(0);
  });

  it('validates identifiers and input before touching the database', async () => {
    const { knowledgeService, bistroPolicies } = await seedRestaurants();

    await expectDomainError(
      knowledgeService.createDocument(
        'Bad Id',
        documentInput(bistroPolicies.id),
      ),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      knowledgeService.createDocument(
        BISTRO,
        documentInput(bistroPolicies.id, { title: '' }),
      ),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      knowledgeService.updateDocument(BISTRO, 'doc_1', {}),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      knowledgeService.listDocuments(BISTRO, { limit: 0 }),
      'VALIDATION_ERROR',
    );
  });
});

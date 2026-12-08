import { describe, expect, it } from 'vitest';
import { DatabaseError } from '../../../src/db/errors.js';
import { DomainError } from '../../../src/domain/errors.js';
import type { CreateKnowledgeDocumentInput } from '../../../src/domain/knowledge.js';
import { createKnowledgeService } from '../../../src/services/knowledge.service.js';
import { createRestaurantService } from '../../../src/services/restaurant.service.js';
import {
  createInMemoryKnowledgeRepository,
  createInMemoryRestaurantRepository,
} from '../../helpers/in-memory-knowledge-repositories.js';

const BISTRO = 'tablemate_bistro';
const GARDEN = 'spice_garden';

function documentInput(
  overrides: Partial<CreateKnowledgeDocumentInput> = {},
): CreateKnowledgeDocumentInput {
  return {
    key: 'allergen_guide',
    categoryId: 'category_bistro_policies',
    title: 'Allergen guide',
    content: 'Mock allergen data for the demo.',
    status: 'PUBLISHED',
    ...overrides,
  };
}

async function createHarness() {
  const restaurantRepository = createInMemoryRestaurantRepository();
  const knowledgeRepository = createInMemoryKnowledgeRepository();
  const restaurantService = createRestaurantService({
    repository: restaurantRepository,
  });
  const service = createKnowledgeService({
    restaurantRepository,
    knowledgeRepository,
  });

  await restaurantService.createRestaurant({
    id: BISTRO,
    profile: { name: 'TableMate Bistro' },
  });
  await restaurantService.createRestaurant({
    id: GARDEN,
    profile: { name: 'Spice Garden' },
  });

  const bistroPolicies = await knowledgeRepository.upsertCategory({
    restaurantId: BISTRO,
    key: 'policies',
    name: 'Policies',
  });
  const bistroFaqs = await knowledgeRepository.upsertCategory({
    restaurantId: BISTRO,
    key: 'faqs',
    name: 'FAQs',
  });
  const gardenPolicies = await knowledgeRepository.upsertCategory({
    restaurantId: GARDEN,
    key: 'policies',
    name: 'Policies',
  });

  return {
    restaurantRepository,
    knowledgeRepository,
    service,
    categories: {
      bistroPolicies,
      bistroFaqs,
      gardenPolicies,
    },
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

describe('KnowledgeService', () => {
  it('lists only the requested restaurant categories', async () => {
    const { service, categories } = await createHarness();

    const bistro = await service.listCategories(BISTRO);
    const garden = await service.listCategories(GARDEN);

    expect(bistro.map((category) => category.key).sort()).toEqual([
      'faqs',
      'policies',
    ]);
    expect(garden.map((category) => category.key)).toEqual(['policies']);
    expect(bistro.map((category) => category.id)).not.toContain(
      categories.gardenPolicies.id,
    );
  });

  it('creates and retrieves a document', async () => {
    const { service, categories } = await createHarness();

    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    expect(created).toMatchObject({
      restaurantId: BISTRO,
      key: 'allergen_guide',
      status: 'PUBLISHED',
    });
    await expect(
      service.getDocument(BISTRO, created.id),
    ).resolves.toMatchObject({ id: created.id, title: 'Allergen guide' });
  });

  it('updates content, status, and category within the same restaurant', async () => {
    const { service, categories } = await createHarness();
    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    const updated = await service.updateDocument(BISTRO, created.id, {
      title: 'Updated allergen guide',
      content: 'Updated mock content.',
      status: 'ARCHIVED',
      categoryId: categories.bistroFaqs.id,
    });

    expect(updated).toMatchObject({
      title: 'Updated allergen guide',
      content: 'Updated mock content.',
      status: 'ARCHIVED',
      categoryId: categories.bistroFaqs.id,
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(
      updated.createdAt.getTime(),
    );
  });

  it('deletes a document and then reports it missing', async () => {
    const { service, categories } = await createHarness();
    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    await expect(
      service.deleteDocument(BISTRO, created.id),
    ).resolves.toBeUndefined();
    await expectDomainError(
      service.getDocument(BISTRO, created.id),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
  });

  it('lists documents with category and status filters', async () => {
    const { service, categories } = await createHarness();
    await service.createDocument(
      BISTRO,
      documentInput({
        key: 'policy_one',
        categoryId: categories.bistroPolicies.id,
        status: 'PUBLISHED',
      }),
    );
    await service.createDocument(
      BISTRO,
      documentInput({
        key: 'policy_two',
        categoryId: categories.bistroPolicies.id,
        status: 'DRAFT',
      }),
    );
    await service.createDocument(
      BISTRO,
      documentInput({
        key: 'faq_one',
        categoryId: categories.bistroFaqs.id,
        status: 'PUBLISHED',
      }),
    );

    const policies = await service.listDocuments(BISTRO, {
      categoryId: categories.bistroPolicies.id,
    });
    expect(policies.total).toBe(2);
    expect(policies.documents.map((document) => document.key).sort()).toEqual([
      'policy_one',
      'policy_two',
    ]);

    const published = await service.listDocuments(BISTRO, {
      status: 'PUBLISHED',
    });
    expect(published.total).toBe(2);
    expect(published.documents.every((document) => document.status === 'PUBLISHED')).toBe(
      true,
    );

    const page = await service.listDocuments(BISTRO, { limit: 1, offset: 1 });
    expect(page.total).toBe(3);
    expect(page.documents).toHaveLength(1);
    expect(page).toMatchObject({ limit: 1, offset: 1 });
  });

  it('reports a missing restaurant for every operation', async () => {
    const { service, categories } = await createHarness();

    await expectDomainError(
      service.listCategories('missing_restaurant'),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      service.createDocument(
        'missing_restaurant',
        documentInput({ categoryId: categories.bistroPolicies.id }),
      ),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      service.getDocument('missing_restaurant', 'doc_1'),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      service.updateDocument('missing_restaurant', 'doc_1', {
        title: 'Updated',
      }),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      service.deleteDocument('missing_restaurant', 'doc_1'),
      'RESTAURANT_NOT_FOUND',
    );
    await expectDomainError(
      service.listDocuments('missing_restaurant'),
      'RESTAURANT_NOT_FOUND',
    );
  });

  it('reports a missing category', async () => {
    const { service, categories } = await createHarness();
    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    await expectDomainError(
      service.createDocument(
        BISTRO,
        documentInput({ key: 'other_doc', categoryId: 'missing_category' }),
      ),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    await expectDomainError(
      service.updateDocument(BISTRO, created.id, {
        categoryId: 'missing_category',
      }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    await expectDomainError(
      service.listDocuments(BISTRO, { categoryId: 'missing_category' }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
  });

  it('reports a missing document', async () => {
    const { service } = await createHarness();

    await expectDomainError(
      service.getDocument(BISTRO, 'missing_document'),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expectDomainError(
      service.updateDocument(BISTRO, 'missing_document', { title: 'Updated' }),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expectDomainError(
      service.deleteDocument(BISTRO, 'missing_document'),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
  });

  it('treats another restaurant document as not found', async () => {
    const { service, categories } = await createHarness();
    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    await expectDomainError(
      service.getDocument(GARDEN, created.id),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expectDomainError(
      service.updateDocument(GARDEN, created.id, { title: 'Hijacked' }),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );
    await expectDomainError(
      service.deleteDocument(GARDEN, created.id),
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
    );

    await expect(
      service.getDocument(BISTRO, created.id),
    ).resolves.toMatchObject({ title: 'Allergen guide' });
  });

  it('rejects another restaurant category on create, update, and filter', async () => {
    const { service, categories } = await createHarness();

    await expectDomainError(
      service.createDocument(
        BISTRO,
        documentInput({
          key: 'cross_tenant',
          categoryId: categories.gardenPolicies.id,
        }),
      ),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );

    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );
    await expectDomainError(
      service.updateDocument(BISTRO, created.id, {
        categoryId: categories.gardenPolicies.id,
      }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    await expectDomainError(
      service.listDocuments(BISTRO, {
        categoryId: categories.gardenPolicies.id,
      }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
  });

  it('rejects duplicate document keys within a restaurant but allows them elsewhere', async () => {
    const { service, categories } = await createHarness();
    await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    await expectDomainError(
      service.createDocument(
        BISTRO,
        documentInput({ categoryId: categories.bistroFaqs.id }),
      ),
      'KNOWLEDGE_DOCUMENT_ALREADY_EXISTS',
    );

    await expect(
      service.createDocument(
        GARDEN,
        documentInput({ categoryId: categories.gardenPolicies.id }),
      ),
    ).resolves.toMatchObject({ restaurantId: GARDEN, key: 'allergen_guide' });
  });

  it('validates identifiers and document input', async () => {
    const { service, categories } = await createHarness();

    await expectDomainError(
      service.createDocument(
        'Bad Id',
        documentInput({ categoryId: categories.bistroPolicies.id }),
      ),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      service.createDocument(
        BISTRO,
        documentInput({
          key: 'Bad Key',
          categoryId: categories.bistroPolicies.id,
        }),
      ),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      service.createDocument(
        BISTRO,
        documentInput({
          categoryId: categories.bistroPolicies.id,
          title: '',
        }),
      ),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      service.updateDocument(BISTRO, 'doc_1', {}),
      'VALIDATION_ERROR',
    );
    await expectDomainError(
      service.listDocuments(BISTRO, { limit: 0 }),
      'VALIDATION_ERROR',
    );
  });

  it('maps malformed persisted metadata to a safe database error', async () => {
    const { service, knowledgeRepository, categories } = await createHarness();
    const created = await service.createDocument(
      BISTRO,
      documentInput({ categoryId: categories.bistroPolicies.id }),
    );

    const stored = knowledgeRepository.documents.get(created.id);
    if (stored === undefined) {
      throw new Error('expected a stored document');
    }
    knowledgeRepository.documents.set(created.id, {
      ...stored,
      metadata: { nested: { value: 1 } },
    });

    await expect(service.getDocument(BISTRO, created.id)).rejects.toBeInstanceOf(
      DatabaseError,
    );
  });
});

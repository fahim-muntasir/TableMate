import { DatabaseError, UniqueConstraintError } from '../db/errors.js';
import { DomainError } from '../domain/errors.js';
import {
  DEFAULT_KNOWLEDGE_DOCUMENT_LIMIT,
  createKnowledgeDocumentInputSchema,
  knowledgeMetadataSchema,
  knowledgeRecordIdSchema,
  listKnowledgeDocumentsOptionsSchema,
  restaurantIdSchema,
  updateKnowledgeDocumentInputSchema,
  type CreateKnowledgeDocumentInput,
  type KnowledgeMetadata,
  type ListKnowledgeDocumentsOptions,
  type UpdateKnowledgeDocumentInput,
} from '../domain/knowledge.js';
import type {
  KnowledgeCategoryRecord,
  KnowledgeDocumentRecord,
  KnowledgeRepository,
} from '../repositories/knowledge.repository.js';
import type { RestaurantRepository } from '../repositories/restaurant.repository.js';
import { parseInput } from './knowledge-validation.js';

export interface KnowledgeDocument
  extends Omit<KnowledgeDocumentRecord, 'metadata'> {
  readonly metadata: KnowledgeMetadata | null;
}

export interface KnowledgeDocumentPage {
  readonly documents: readonly KnowledgeDocument[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export interface KnowledgeService {
  listCategories(restaurantId: string): Promise<readonly KnowledgeCategoryRecord[]>;
  createDocument(
    restaurantId: string,
    input: CreateKnowledgeDocumentInput,
  ): Promise<KnowledgeDocument>;
  getDocument(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeDocument>;
  updateDocument(
    restaurantId: string,
    documentId: string,
    input: UpdateKnowledgeDocumentInput,
  ): Promise<KnowledgeDocument>;
  deleteDocument(restaurantId: string, documentId: string): Promise<void>;
  listDocuments(
    restaurantId: string,
    options?: ListKnowledgeDocumentsOptions,
  ): Promise<KnowledgeDocumentPage>;
}

export interface KnowledgeServiceOptions {
  readonly restaurantRepository: RestaurantRepository;
  readonly knowledgeRepository: KnowledgeRepository;
}

function toDocument(record: KnowledgeDocumentRecord): KnowledgeDocument {
  if (record.metadata === null || record.metadata === undefined) {
    return { ...record, metadata: null };
  }

  const parsed = knowledgeMetadataSchema.safeParse(record.metadata);
  if (!parsed.success) {
    throw new DatabaseError();
  }

  return { ...record, metadata: parsed.data };
}

function parseRestaurantId(restaurantId: string): string {
  return parseInput(restaurantIdSchema, restaurantId, 'Invalid restaurant id');
}

function parseDocumentId(documentId: string): string {
  return parseInput(
    knowledgeRecordIdSchema,
    documentId,
    'Invalid knowledge document id',
  );
}

export function createKnowledgeService({
  restaurantRepository,
  knowledgeRepository,
}: KnowledgeServiceOptions): KnowledgeService {
  async function ensureRestaurant(restaurantId: string): Promise<void> {
    const restaurant = await restaurantRepository.findById(restaurantId);
    if (restaurant === null) {
      throw new DomainError('RESTAURANT_NOT_FOUND');
    }
  }

  async function ensureCategory(
    restaurantId: string,
    categoryId: string,
  ): Promise<void> {
    const category = await knowledgeRepository.findCategory(
      restaurantId,
      categoryId,
    );
    if (category === null) {
      throw new DomainError('KNOWLEDGE_CATEGORY_NOT_FOUND');
    }
  }

  return {
    async listCategories(restaurantId) {
      const id = parseRestaurantId(restaurantId);
      await ensureRestaurant(id);

      return knowledgeRepository.listCategories(id);
    },

    async createDocument(restaurantId, input) {
      const id = parseRestaurantId(restaurantId);
      const parsed = parseInput(
        createKnowledgeDocumentInputSchema,
        input,
        'Invalid knowledge document input',
      );
      await ensureRestaurant(id);
      await ensureCategory(id, parsed.categoryId);

      try {
        const created = await knowledgeRepository.createDocument({
          restaurantId: id,
          ...parsed,
        });
        return toDocument(created);
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw new DomainError('KNOWLEDGE_DOCUMENT_ALREADY_EXISTS');
        }
        throw error;
      }
    },

    async getDocument(restaurantId, documentId) {
      const id = parseRestaurantId(restaurantId);
      const parsedDocumentId = parseDocumentId(documentId);
      await ensureRestaurant(id);

      const document = await knowledgeRepository.findDocument(
        id,
        parsedDocumentId,
      );
      if (document === null) {
        throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
      }

      return toDocument(document);
    },

    async updateDocument(restaurantId, documentId, input) {
      const id = parseRestaurantId(restaurantId);
      const parsedDocumentId = parseDocumentId(documentId);
      const parsed = parseInput(
        updateKnowledgeDocumentInputSchema,
        input,
        'Invalid knowledge document input',
      );
      await ensureRestaurant(id);

      if (parsed.categoryId !== undefined) {
        await ensureCategory(id, parsed.categoryId);
      }

      try {
        const updated = await knowledgeRepository.updateDocument(
          id,
          parsedDocumentId,
          parsed,
        );
        if (updated === null) {
          throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
        }

        return toDocument(updated);
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw new DomainError('KNOWLEDGE_DOCUMENT_ALREADY_EXISTS');
        }
        throw error;
      }
    },

    async deleteDocument(restaurantId, documentId) {
      const id = parseRestaurantId(restaurantId);
      const parsedDocumentId = parseDocumentId(documentId);
      await ensureRestaurant(id);

      const deleted = await knowledgeRepository.deleteDocument(
        id,
        parsedDocumentId,
      );
      if (!deleted) {
        throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
      }
    },

    async listDocuments(restaurantId, options) {
      const id = parseRestaurantId(restaurantId);
      const parsed = parseInput(
        listKnowledgeDocumentsOptionsSchema,
        options ?? {},
        'Invalid knowledge document filters',
      );
      await ensureRestaurant(id);

      if (parsed.categoryId !== undefined) {
        await ensureCategory(id, parsed.categoryId);
      }

      const limit = parsed.limit ?? DEFAULT_KNOWLEDGE_DOCUMENT_LIMIT;
      const offset = parsed.offset ?? 0;
      const page = await knowledgeRepository.listDocuments(id, {
        limit,
        offset,
        ...(parsed.categoryId === undefined
          ? {}
          : { categoryId: parsed.categoryId }),
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
      });

      return {
        documents: page.documents.map(toDocument),
        total: page.total,
        limit,
        offset,
      };
    },
  };
}

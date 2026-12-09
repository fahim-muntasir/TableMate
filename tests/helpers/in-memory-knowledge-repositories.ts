import { DatabaseError, UniqueConstraintError } from '../../src/db/errors.js';
import type { RestaurantProfileFields } from '../../src/domain/knowledge.js';
import type {
  CreateKnowledgeDocumentData,
  KnowledgeCategoryRecord,
  KnowledgeDocumentRecord,
  KnowledgeRepository,
  ListKnowledgeDocumentsFilter,
  UpdateKnowledgeDocumentData,
  UpsertKnowledgeCategoryData,
  UpsertKnowledgeDocumentData,
} from '../../src/repositories/knowledge.repository.js';
import type {
  CreateRestaurantData,
  RestaurantProfileRecord,
  RestaurantRecord,
  RestaurantRepository,
  UpdateRestaurantProfileData,
} from '../../src/repositories/restaurant.repository.js';

const BASE_TIME = Date.parse('2026-12-01T00:00:00.000Z');

/** Deterministic, monotonic timestamps so update assertions stay stable. */
function createClock(): () => Date {
  let tick = 0;
  return () => new Date(BASE_TIME + tick++);
}

function mergeDefined<T extends object>(base: T, patch: object): T {
  const merged: Record<string, unknown> = {
    ...(base as Record<string, unknown>),
  };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged as T;
}

function profileFromFields(
  restaurantId: string,
  profile: RestaurantProfileFields,
  now: Date,
): RestaurantProfileRecord {
  return {
    id: `profile_${restaurantId}`,
    restaurantId,
    name: profile.name,
    description: profile.description ?? null,
    introduction: profile.introduction ?? null,
    addressLine1: profile.addressLine1 ?? null,
    addressLine2: profile.addressLine2 ?? null,
    city: profile.city ?? null,
    postalCode: profile.postalCode ?? null,
    country: profile.country ?? null,
    phone: profile.phone ?? null,
    email: profile.email ?? null,
    website: profile.website ?? null,
    timezone: profile.timezone ?? null,
    openingHours: profile.openingHours ?? null,
    generalInfo: profile.generalInfo ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

export interface InMemoryRestaurantRepository extends RestaurantRepository {
  readonly restaurants: Map<string, RestaurantRecord>;
  readonly profiles: Map<string, RestaurantProfileRecord>;
  /** Adds a restaurant row without a profile to exercise missing-profile paths. */
  seedRestaurantRow(id: string): void;
}

/** Deterministic repository double that mirrors the production constraints. */
export function createInMemoryRestaurantRepository(): InMemoryRestaurantRepository {
  const restaurants = new Map<string, RestaurantRecord>();
  const profiles = new Map<string, RestaurantProfileRecord>();
  const now = createClock();

  function findProfile(restaurantId: string): RestaurantProfileRecord | null {
    return profiles.get(restaurantId) ?? null;
  }

  function writeProfile(
    restaurantId: string,
    profile: RestaurantProfileFields,
    createdAt?: Date,
  ): RestaurantProfileRecord {
    const timestamp = now();
    const record = profileFromFields(restaurantId, profile, createdAt ?? timestamp);
    profiles.set(restaurantId, { ...record, updatedAt: timestamp });
    return profiles.get(restaurantId)!;
  }

  return {
    restaurants,
    profiles,

    seedRestaurantRow(id) {
      const timestamp = now();
      restaurants.set(id, {
        id,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    },

    async createWithProfile({ id, profile }: CreateRestaurantData) {
      if (restaurants.has(id) || profiles.has(id)) {
        throw new UniqueConstraintError(['id']);
      }

      const timestamp = now();
      restaurants.set(id, {
        id,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      return writeProfile(id, profile, timestamp);
    },

    async upsertWithProfile({ id, profile }: CreateRestaurantData) {
      if (!restaurants.has(id)) {
        const timestamp = now();
        restaurants.set(id, {
          id,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      }

      const existing = findProfile(id);
      if (existing === null) {
        return writeProfile(id, profile);
      }

      return writeProfile(id, profile, existing.createdAt);
    },

    async findById(id) {
      return restaurants.get(id) ?? null;
    },

    async findProfile(restaurantId) {
      return findProfile(restaurantId);
    },

    async updateProfile(restaurantId, input: UpdateRestaurantProfileData) {
      const existing = findProfile(restaurantId);
      if (existing === null) {
        return null;
      }

      const updated = mergeDefined(existing, input);
      const record: RestaurantProfileRecord = {
        ...updated,
        updatedAt: now(),
      };
      profiles.set(restaurantId, record);
      return record;
    },
  };
}

export interface InMemoryKnowledgeRepository extends KnowledgeRepository {
  readonly categories: Map<string, KnowledgeCategoryRecord>;
  readonly documents: Map<string, KnowledgeDocumentRecord>;
}

function categoryKey(restaurantId: string, id: string): string {
  return `${restaurantId}:${id}`;
}

function documentFromInput(
  input: CreateKnowledgeDocumentData,
  now: Date,
): KnowledgeDocumentRecord {
  return {
    id: `doc_${input.restaurantId}_${input.key}`,
    restaurantId: input.restaurantId,
    categoryId: input.categoryId,
    key: input.key,
    title: input.title,
    content: input.content,
    description: input.description ?? null,
    source: input.source ?? null,
    metadata: input.metadata ?? null,
    status: input.status ?? 'DRAFT',
    createdAt: now,
    updatedAt: now,
  };
}

/** Deterministic repository double that mirrors scoping and constraints. */
export function createInMemoryKnowledgeRepository(): InMemoryKnowledgeRepository {
  const categories = new Map<string, KnowledgeCategoryRecord>();
  const documents = new Map<string, KnowledgeDocumentRecord>();
  const now = createClock();

  function findCategory(
    restaurantId: string,
    categoryId: string,
  ): KnowledgeCategoryRecord | null {
    const category = categories.get(categoryKey(restaurantId, categoryId));
    return category === undefined ? null : category;
  }

  function findDocument(
    restaurantId: string,
    documentId: string,
  ): KnowledgeDocumentRecord | null {
    const document = documents.get(documentId);
    return document !== undefined && document.restaurantId === restaurantId
      ? document
      : null;
  }

  function ensureCategory(restaurantId: string, categoryId: string): void {
    if (findCategory(restaurantId, categoryId) === null) {
      throw new DatabaseError();
    }
  }

  function assertUniqueKey(
    restaurantId: string,
    key: string,
    exceptId?: string,
  ): void {
    for (const document of documents.values()) {
      if (
        document.restaurantId === restaurantId &&
        document.key === key &&
        document.id !== exceptId
      ) {
        throw new UniqueConstraintError(['restaurantId', 'key']);
      }
    }
  }

  return {
    categories,
    documents,

    async findCategory(restaurantId, categoryId) {
      return findCategory(restaurantId, categoryId);
    },

    async findCategoryByKey(restaurantId, key) {
      return (
        [...categories.values()].find(
          (category) =>
            category.restaurantId === restaurantId && category.key === key,
        ) ?? null
      );
    },

    async listCategories(restaurantId) {
      return [...categories.values()]
        .filter((category) => category.restaurantId === restaurantId)
        .sort(
          (left, right) =>
            left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
        );
    },

    async upsertCategory(input: UpsertKnowledgeCategoryData) {
      const existing = [...categories.values()].find(
        (category) =>
          category.restaurantId === input.restaurantId &&
          category.key === input.key,
      );
      const timestamp = now();

      if (existing === undefined) {
        const category: KnowledgeCategoryRecord = {
          id: `category_${input.restaurantId}_${input.key}`,
          restaurantId: input.restaurantId,
          key: input.key,
          name: input.name,
          description: input.description ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        categories.set(
          categoryKey(category.restaurantId, category.id),
          category,
        );
        return category;
      }

      const category: KnowledgeCategoryRecord = {
        ...existing,
        name: input.name,
        description: input.description ?? null,
        updatedAt: timestamp,
      };
      categories.set(categoryKey(category.restaurantId, category.id), category);
      return category;
    },

    async createDocument(input) {
      ensureCategory(input.restaurantId, input.categoryId);
      assertUniqueKey(input.restaurantId, input.key);

      const timestamp = now();
      const document = documentFromInput(input, timestamp);
      documents.set(document.id, document);
      return document;
    },

    async upsertDocument(input: UpsertKnowledgeDocumentData) {
      ensureCategory(input.restaurantId, input.categoryId);

      const existing = [...documents.values()].find(
        (document) =>
          document.restaurantId === input.restaurantId &&
          document.key === input.key,
      );
      const timestamp = now();

      if (existing === undefined) {
        const document = documentFromInput(input, timestamp);
        documents.set(document.id, document);
        return document;
      }

      const document: KnowledgeDocumentRecord = {
        ...existing,
        categoryId: input.categoryId,
        title: input.title,
        content: input.content,
        description: input.description ?? null,
        source: input.source ?? null,
        metadata: input.metadata ?? null,
        status: input.status ?? existing.status,
        updatedAt: timestamp,
      };
      documents.set(document.id, document);
      return document;
    },

    async findDocument(restaurantId, documentId) {
      return findDocument(restaurantId, documentId);
    },

    async updateDocument(
      restaurantId: string,
      documentId: string,
      input: UpdateKnowledgeDocumentData,
    ) {
      const existing = findDocument(restaurantId, documentId);
      if (existing === null) {
        return null;
      }

      if (input.categoryId !== undefined) {
        ensureCategory(restaurantId, input.categoryId);
      }
      if (input.key !== undefined) {
        assertUniqueKey(restaurantId, input.key, documentId);
      }

      const updated = mergeDefined(existing, input);
      const document: KnowledgeDocumentRecord = {
        ...updated,
        updatedAt: now(),
      };
      documents.set(document.id, document);
      return document;
    },

    async deleteDocument(restaurantId, documentId) {
      if (findDocument(restaurantId, documentId) === null) {
        return false;
      }
      return documents.delete(documentId);
    },

    async listDocuments(
      restaurantId: string,
      filter: ListKnowledgeDocumentsFilter,
    ) {
      const matching = [...documents.values()]
        .filter(
          (document) =>
            document.restaurantId === restaurantId &&
            (filter.categoryId === undefined ||
              document.categoryId === filter.categoryId) &&
            (filter.status === undefined || document.status === filter.status),
        )
        .sort(
          (left, right) =>
            right.updatedAt.getTime() - left.updatedAt.getTime() ||
            left.id.localeCompare(right.id),
        );

      return {
        documents: matching.slice(filter.offset, filter.offset + filter.limit),
        total: matching.length,
      };
    },
  };
}

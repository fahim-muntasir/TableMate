import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { asDatabaseError } from '../db/errors.js';
import type { KnowledgeDocumentStatus } from '../domain/knowledge.js';

export interface KnowledgeCategoryRecord {
  readonly id: string;
  readonly restaurantId: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface KnowledgeDocumentRecord {
  readonly id: string;
  readonly restaurantId: string;
  readonly categoryId: string;
  readonly key: string;
  readonly title: string;
  readonly content: string;
  readonly description: string | null;
  readonly source: string | null;
  /** Raw JSON; the service validates it before returning it to callers. */
  readonly metadata: unknown;
  readonly status: KnowledgeDocumentStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface UpsertKnowledgeCategoryData {
  readonly restaurantId: string;
  readonly key: string;
  readonly name: string;
  readonly description?: string | null | undefined;
}

export interface CreateKnowledgeDocumentData {
  readonly restaurantId: string;
  readonly categoryId: string;
  readonly key: string;
  readonly title: string;
  readonly content: string;
  readonly description?: string | null | undefined;
  readonly source?: string | null | undefined;
  readonly metadata?: unknown;
  readonly status?: KnowledgeDocumentStatus | undefined;
}

export type UpsertKnowledgeDocumentData = CreateKnowledgeDocumentData;

export interface UpdateKnowledgeDocumentData {
  readonly key?: string | undefined;
  readonly categoryId?: string | undefined;
  readonly title?: string | undefined;
  readonly content?: string | undefined;
  readonly description?: string | null | undefined;
  readonly source?: string | null | undefined;
  readonly metadata?: unknown;
  readonly status?: KnowledgeDocumentStatus | undefined;
}

export interface ListKnowledgeDocumentsFilter {
  readonly categoryId?: string;
  readonly status?: KnowledgeDocumentStatus;
  readonly limit: number;
  readonly offset: number;
}

export interface KnowledgeDocumentPage {
  readonly documents: readonly KnowledgeDocumentRecord[];
  readonly total: number;
}

export interface KnowledgeRepository {
  findCategory(
    restaurantId: string,
    categoryId: string,
  ): Promise<KnowledgeCategoryRecord | null>;
  findCategoryByKey(
    restaurantId: string,
    key: string,
  ): Promise<KnowledgeCategoryRecord | null>;
  listCategories(restaurantId: string): Promise<readonly KnowledgeCategoryRecord[]>;
  upsertCategory(
    input: UpsertKnowledgeCategoryData,
  ): Promise<KnowledgeCategoryRecord>;
  createDocument(
    input: CreateKnowledgeDocumentData,
  ): Promise<KnowledgeDocumentRecord>;
  upsertDocument(
    input: UpsertKnowledgeDocumentData,
  ): Promise<KnowledgeDocumentRecord>;
  findDocument(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentRecord | null>;
  updateDocument(
    restaurantId: string,
    documentId: string,
    input: UpdateKnowledgeDocumentData,
  ): Promise<KnowledgeDocumentRecord | null>;
  deleteDocument(restaurantId: string, documentId: string): Promise<boolean>;
  listDocuments(
    restaurantId: string,
    filter: ListKnowledgeDocumentsFilter,
  ): Promise<KnowledgeDocumentPage>;
}

const categorySelect = {
  id: true,
  restaurantId: true,
  key: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
} as const;

const documentSelect = {
  id: true,
  restaurantId: true,
  categoryId: true,
  key: true,
  title: true,
  content: true,
  description: true,
  source: true,
  metadata: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface CategoryRow {
  id: string;
  restaurantId: string;
  key: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DocumentRow {
  id: string;
  restaurantId: string;
  categoryId: string;
  key: string;
  title: string;
  content: string;
  description: string | null;
  source: string | null;
  metadata: Prisma.JsonValue | null;
  status: KnowledgeDocumentStatus;
  createdAt: Date;
  updatedAt: Date;
}

function withoutUndefined<T extends Record<string, unknown>>(
  value: T,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

function toJsonInput(
  value: unknown,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput {
  if (value === null) {
    return Prisma.DbNull;
  }

  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function toCategoryRecord(row: CategoryRow): KnowledgeCategoryRecord {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    key: row.key,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDocumentRecord(row: DocumentRow): KnowledgeDocumentRecord {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    categoryId: row.categoryId,
    key: row.key,
    title: row.title,
    content: row.content,
    description: row.description,
    source: row.source,
    metadata: row.metadata,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function optionalDocumentData(
  input: Pick<
    CreateKnowledgeDocumentData,
    'description' | 'source' | 'metadata' | 'status'
  >,
): Record<string, unknown> {
  return withoutUndefined({
    description: input.description,
    source: input.source,
    metadata:
      input.metadata === undefined ? undefined : toJsonInput(input.metadata),
    status: input.status,
  });
}

export function createKnowledgeRepository(
  prisma: PrismaClient,
): KnowledgeRepository {
  async function findDocument(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentRecord | null> {
    try {
      const row = await prisma.knowledgeDocument.findFirst({
        where: { id: documentId, restaurantId },
        select: documentSelect,
      });

      return row === null ? null : toDocumentRecord(row);
    } catch (error) {
      throw asDatabaseError(error) ?? error;
    }
  }

  return {
    async findCategory(restaurantId, categoryId) {
      try {
        const row = await prisma.knowledgeCategory.findFirst({
          where: { id: categoryId, restaurantId },
          select: categorySelect,
        });

        return row === null ? null : toCategoryRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async findCategoryByKey(restaurantId, key) {
      try {
        const row = await prisma.knowledgeCategory.findFirst({
          where: { restaurantId, key },
          select: categorySelect,
        });

        return row === null ? null : toCategoryRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async listCategories(restaurantId) {
      try {
        const rows = await prisma.knowledgeCategory.findMany({
          where: { restaurantId },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          select: categorySelect,
        });

        return rows.map(toCategoryRecord);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async upsertCategory(input) {
      try {
        const optionalDescription =
          input.description === undefined
            ? {}
            : { description: input.description };
        const row = await prisma.knowledgeCategory.upsert({
          where: {
            restaurantId_key: {
              restaurantId: input.restaurantId,
              key: input.key,
            },
          },
          create: {
            restaurantId: input.restaurantId,
            key: input.key,
            name: input.name,
            ...optionalDescription,
          },
          update: {
            name: input.name,
            ...optionalDescription,
          },
          select: categorySelect,
        });

        return toCategoryRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async createDocument(input) {
      try {
        const row = await prisma.knowledgeDocument.create({
          data: {
            restaurantId: input.restaurantId,
            categoryId: input.categoryId,
            key: input.key,
            title: input.title,
            content: input.content,
            ...optionalDocumentData(input),
          },
          select: documentSelect,
        });

        return toDocumentRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async upsertDocument(input) {
      try {
        const optional = optionalDocumentData(input);
        const row = await prisma.knowledgeDocument.upsert({
          where: {
            restaurantId_key: {
              restaurantId: input.restaurantId,
              key: input.key,
            },
          },
          create: {
            restaurantId: input.restaurantId,
            categoryId: input.categoryId,
            key: input.key,
            title: input.title,
            content: input.content,
            ...optional,
          },
          update: {
            categoryId: input.categoryId,
            title: input.title,
            content: input.content,
            ...optional,
          },
          select: documentSelect,
        });

        return toDocumentRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    findDocument,

    async updateDocument(restaurantId, documentId, input) {
      try {
        const data = withoutUndefined({
          key: input.key,
          categoryId: input.categoryId,
          title: input.title,
          content: input.content,
          description: input.description,
          source: input.source,
          metadata:
            input.metadata === undefined
              ? undefined
              : toJsonInput(input.metadata),
          status: input.status,
        }) as Prisma.KnowledgeDocumentUncheckedUpdateManyInput;

        const result = await prisma.knowledgeDocument.updateMany({
          where: { id: documentId, restaurantId },
          data,
        });

        return result.count === 0
          ? null
          : await findDocument(restaurantId, documentId);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async deleteDocument(restaurantId, documentId) {
      try {
        const result = await prisma.knowledgeDocument.deleteMany({
          where: { id: documentId, restaurantId },
        });

        return result.count > 0;
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async listDocuments(restaurantId, filter) {
      try {
        const where: Prisma.KnowledgeDocumentWhereInput = { restaurantId };
        if (filter.categoryId !== undefined) {
          where.categoryId = filter.categoryId;
        }
        if (filter.status !== undefined) {
          where.status = filter.status;
        }

        const [rows, total] = await Promise.all([
          prisma.knowledgeDocument.findMany({
            where,
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
            skip: filter.offset,
            take: filter.limit,
            select: documentSelect,
          }),
          prisma.knowledgeDocument.count({ where }),
        ]);

        return { documents: rows.map(toDocumentRecord), total };
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },
  };
}

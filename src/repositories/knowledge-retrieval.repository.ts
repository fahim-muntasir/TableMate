import { type PrismaClient } from '../generated/prisma/client.js';
import { asDatabaseError } from '../db/errors.js';
import { toVectorLiteral } from './pgvector.js';

export interface ActiveEmbeddingConfigRecord {
  readonly embeddingModel: string | null;
  readonly embeddingDimensions: number | null;
}

/**
 * One row of the vector search. `distance` is the raw pgvector cosine distance,
 * which the service converts into a user-facing similarity score.
 */
export interface RetrievalChunkMatch {
  readonly chunkId: string;
  readonly content: string;
  readonly distance: number;
  readonly restaurantId: string;
  readonly documentId: string;
  readonly documentKey: string;
  readonly documentTitle: string;
  readonly categoryId: string;
  readonly categoryKey: string;
  readonly categoryName: string;
  readonly source: string | null;
  readonly chunkIndex: number;
  readonly version: number;
  readonly metadata: unknown;
}

export interface RetrievalSearchInput {
  readonly restaurantId: string;
  readonly queryEmbedding: readonly number[];
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;
  readonly topK: number;
  /** Maximum accepted cosine distance, i.e. `1 - minSimilarity`. */
  readonly maxDistance: number;
  readonly categoryId?: string;
  readonly metadataFilters?: Readonly<Record<string, string>>;
}

export interface KnowledgeRetrievalRepository {
  /**
   * Embedding configurations of every published document with an active,
   * completed ingestion. The service uses this to refuse cross-model search.
   */
  findActiveEmbeddingConfigs(
    restaurantId: string,
  ): Promise<readonly ActiveEmbeddingConfigRecord[]>;
  searchChunks(
    input: RetrievalSearchInput,
  ): Promise<readonly RetrievalChunkMatch[]>;
}

interface EmbeddingConfigRow {
  embeddingModel: string | null;
  embeddingDimensions: number | null;
}

interface RetrievalRow {
  chunkId: string;
  content: string;
  distance: number | string;
  restaurantId: string;
  documentId: string;
  documentKey: string;
  documentTitle: string;
  categoryId: string;
  categoryKey: string;
  categoryName: string;
  source: string | null;
  chunkIndex: number;
  version: number;
  metadata: unknown;
}

function metadataFilterParameter(
  filters: Readonly<Record<string, string>> | undefined,
): string | null {
  if (filters === undefined) {
    return null;
  }

  const entries = Object.entries(filters).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === 'string' && entry[1].length > 0,
  );

  return entries.length === 0
    ? null
    : JSON.stringify(Object.fromEntries(entries));
}

function toMatch(row: RetrievalRow): RetrievalChunkMatch {
  return {
    chunkId: row.chunkId,
    content: row.content,
    distance: Number(row.distance),
    restaurantId: row.restaurantId,
    documentId: row.documentId,
    documentKey: row.documentKey,
    documentTitle: row.documentTitle,
    categoryId: row.categoryId,
    categoryKey: row.categoryKey,
    categoryName: row.categoryName,
    source: row.source,
    chunkIndex: row.chunkIndex,
    version: row.version,
    metadata: row.metadata,
  };
}

export function createKnowledgeRetrievalRepository(
  prisma: PrismaClient,
): KnowledgeRetrievalRepository {
  return {
    async findActiveEmbeddingConfigs(restaurantId) {
      try {
        return await prisma.$queryRaw<EmbeddingConfigRow[]>`
          SELECT DISTINCT
            i."embeddingModel" AS "embeddingModel",
            i."embeddingDimensions" AS "embeddingDimensions"
          FROM "KnowledgeDocumentIngestion" i
          JOIN "KnowledgeDocument" d
            ON d."id" = i."documentId"
           AND d."restaurantId" = i."restaurantId"
          WHERE i."restaurantId" = ${restaurantId}
            AND d."status" = 'PUBLISHED'
            AND i."status" = 'COMPLETED'
            AND i."version" > 0
        `;
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async searchChunks(input) {
      try {
        // The vector and filters are bound parameters. The only SQL text that
        // varies is fixed; no caller value is ever concatenated into the query.
        const vector = toVectorLiteral(input.queryEmbedding);
        const categoryId = input.categoryId ?? null;
        const metadataJson = metadataFilterParameter(input.metadataFilters);

        const rows = await prisma.$queryRaw<RetrievalRow[]>`
          SELECT
            c."id" AS "chunkId",
            c."content" AS "content",
            (c."embedding" <=> ${vector}::vector) AS "distance",
            c."restaurantId" AS "restaurantId",
            c."documentId" AS "documentId",
            d."key" AS "documentKey",
            d."title" AS "documentTitle",
            c."categoryId" AS "categoryId",
            cat."key" AS "categoryKey",
            cat."name" AS "categoryName",
            c."source" AS "source",
            c."chunkIndex" AS "chunkIndex",
            c."version" AS "version",
            c."metadata" AS "metadata"
          FROM "KnowledgeChunk" c
          JOIN "KnowledgeDocument" d
            ON d."id" = c."documentId"
           AND d."restaurantId" = c."restaurantId"
          JOIN "KnowledgeDocumentIngestion" i
            ON i."id" = c."ingestionId"
           AND i."restaurantId" = c."restaurantId"
           AND i."documentId" = c."documentId"
          JOIN "KnowledgeCategory" cat
            ON cat."id" = c."categoryId"
           AND cat."restaurantId" = c."restaurantId"
          WHERE c."restaurantId" = ${input.restaurantId}
            AND d."status" = 'PUBLISHED'
            AND i."status" = 'COMPLETED'
            AND c."version" = i."version"
            AND i."embeddingModel" = ${input.embeddingModel}
            AND i."embeddingDimensions" = ${input.embeddingDimensions}
            AND (${categoryId}::text IS NULL OR c."categoryId" = ${categoryId})
            AND (
              ${metadataJson}::jsonb IS NULL
              OR c."metadata" @> ${metadataJson}::jsonb
            )
            AND (c."embedding" <=> ${vector}::vector) <= ${input.maxDistance}
          ORDER BY c."embedding" <=> ${vector}::vector ASC
          LIMIT ${input.topK}
        `;

        return rows.map(toMatch);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },
  };
}

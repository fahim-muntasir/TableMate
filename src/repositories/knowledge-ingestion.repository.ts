import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { asDatabaseError } from '../db/errors.js';
import { DomainError } from '../domain/errors.js';
import {
  IngestionError,
  type KnowledgeIngestionStatus,
} from '../domain/ingestion.js';

export interface KnowledgeDocumentIngestionRecord {
  readonly id: string;
  readonly restaurantId: string;
  readonly documentId: string;
  readonly status: KnowledgeIngestionStatus;
  readonly version: number;
  readonly contentHash: string | null;
  readonly embeddingModel: string | null;
  readonly embeddingDimensions: number | null;
  readonly pipelineConfigHash: string | null;
  readonly chunkCount: number;
  readonly attemptCount: number;
  readonly lastProcessedAt: Date | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface KnowledgeChunkRecord {
  readonly id: string;
  readonly restaurantId: string;
  readonly documentId: string;
  readonly ingestionId: string;
  readonly version: number;
  readonly chunkIndex: number;
  readonly categoryId: string;
  readonly title: string;
  readonly source: string | null;
  readonly content: string;
  readonly contentHash: string;
  readonly metadata: unknown;
  readonly createdAt: Date;
}

export interface StagedChunk {
  readonly index: number;
  readonly content: string;
  readonly contentHash: string;
}

export interface ActivateIngestionInput {
  readonly restaurantId: string;
  readonly documentId: string;
  readonly ingestionId: string;
  /** Version observed before embedding; activation is rejected if it changed. */
  readonly expectedVersion: number;
  /** Raw document content snapshot that was chunked and embedded. */
  readonly expectedContent: string;
  readonly contentHash: string;
  readonly pipelineConfigHash: string;
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;
  readonly chunks: readonly StagedChunk[];
  readonly embeddings: readonly (readonly number[])[];
  readonly title: string;
  readonly source: string | null;
  readonly categoryId: string;
  readonly metadata: unknown;
  readonly processedAt: Date;
}

export interface ActivatedIngestion {
  readonly version: number;
  readonly chunkCount: number;
}

export interface ChunkSnapshot {
  readonly title: string;
  readonly source: string | null;
  readonly categoryId: string;
  readonly metadata: unknown;
}

export interface KnowledgeIngestionRepository {
  ensureIngestion(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentIngestionRecord>;
  findIngestion(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentIngestionRecord | null>;
  markProcessing(
    restaurantId: string,
    documentId: string,
    staleBefore: Date,
  ): Promise<boolean>;
  markFailed(
    restaurantId: string,
    documentId: string,
    ingestionId: string,
    errorCode: string,
    at: Date,
  ): Promise<void>;
  activateIngestion(
    input: ActivateIngestionInput,
  ): Promise<ActivatedIngestion>;
  refreshChunkSnapshots(
    restaurantId: string,
    documentId: string,
    version: number,
    snapshot: ChunkSnapshot,
  ): Promise<void>;
  listChunks(
    restaurantId: string,
    documentId: string,
    version?: number,
  ): Promise<readonly KnowledgeChunkRecord[]>;
}

const ingestionSelect = {
  id: true,
  restaurantId: true,
  documentId: true,
  status: true,
  version: true,
  contentHash: true,
  embeddingModel: true,
  embeddingDimensions: true,
  pipelineConfigHash: true,
  chunkCount: true,
  attemptCount: true,
  lastProcessedAt: true,
  lastErrorCode: true,
  lastErrorAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const chunkSelect = {
  id: true,
  restaurantId: true,
  documentId: true,
  ingestionId: true,
  version: true,
  chunkIndex: true,
  categoryId: true,
  title: true,
  source: true,
  content: true,
  contentHash: true,
  metadata: true,
  createdAt: true,
} as const;

interface IngestionRow {
  id: string;
  restaurantId: string;
  documentId: string;
  status: KnowledgeIngestionStatus;
  version: number;
  contentHash: string | null;
  embeddingModel: string | null;
  embeddingDimensions: number | null;
  pipelineConfigHash: string | null;
  chunkCount: number;
  attemptCount: number;
  lastProcessedAt: Date | null;
  lastErrorCode: string | null;
  lastErrorAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ChunkRow {
  id: string;
  restaurantId: string;
  documentId: string;
  ingestionId: string;
  version: number;
  chunkIndex: number;
  categoryId: string;
  title: string;
  source: string | null;
  content: string;
  contentHash: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

function toIngestionRecord(
  row: IngestionRow,
): KnowledgeDocumentIngestionRecord {
  return { ...row };
}

function toChunkRecord(row: ChunkRow): KnowledgeChunkRecord {
  return { ...row };
}

/**
 * pgvector accepts a bracketed list. Values were validated and normalized
 * before this point; the cast is applied in SQL, never interpolated.
 */
function toVectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((value) => String(value)).join(',')}]`;
}

function metadataParameter(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

export function createKnowledgeIngestionRepository(
  prisma: PrismaClient,
): KnowledgeIngestionRepository {
  return {
    async ensureIngestion(restaurantId, documentId) {
      try {
        const row = await prisma.knowledgeDocumentIngestion.upsert({
          where: {
            restaurantId_documentId: { restaurantId, documentId },
          },
          create: { restaurantId, documentId },
          update: {},
          select: ingestionSelect,
        });

        return toIngestionRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async findIngestion(restaurantId, documentId) {
      try {
        const row = await prisma.knowledgeDocumentIngestion.findFirst({
          where: { restaurantId, documentId },
          select: ingestionSelect,
        });

        return row === null ? null : toIngestionRecord(row);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async markProcessing(restaurantId, documentId, staleBefore) {
      try {
        const result = await prisma.knowledgeDocumentIngestion.updateMany({
          where: {
            restaurantId,
            documentId,
            OR: [
              { status: { in: ['PENDING', 'COMPLETED', 'FAILED'] } },
              { status: 'PROCESSING', updatedAt: { lt: staleBefore } },
            ],
          },
          data: {
            status: 'PROCESSING',
            attemptCount: { increment: 1 },
            lastErrorCode: null,
            lastErrorAt: null,
          },
        });

        return result.count > 0;
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async markFailed(restaurantId, documentId, ingestionId, errorCode, at) {
      try {
        await prisma.knowledgeDocumentIngestion.updateMany({
          where: { id: ingestionId, restaurantId, documentId },
          data: {
            status: 'FAILED',
            lastErrorCode: errorCode,
            lastErrorAt: at,
          },
        });
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async activateIngestion(input) {
      try {
        return await prisma.$transaction(
          async (tx) => {
            // The row lock prevents a document update from committing between
            // the snapshot check and activation.
            const documentRows = await tx.$queryRaw<{ content: string }[]>`
              SELECT "content"
              FROM "KnowledgeDocument"
              WHERE "id" = ${input.documentId}
                AND "restaurantId" = ${input.restaurantId}
              FOR UPDATE
            `;
            const documentRow = documentRows[0];
            if (documentRow === undefined) {
              throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
            }
            if (documentRow.content !== input.expectedContent) {
              throw new IngestionError('INGESTION_CONCURRENT_MODIFICATION');
            }

            // Lock and verify the active version before writing any chunk. A
            // stale caller is rejected here instead of colliding with the
            // unique chunk-position constraint.
            const ingestionRows = await tx.$queryRaw<{ version: number }[]>`
              SELECT "version"
              FROM "KnowledgeDocumentIngestion"
              WHERE "id" = ${input.ingestionId}
                AND "restaurantId" = ${input.restaurantId}
                AND "documentId" = ${input.documentId}
              FOR UPDATE
            `;
            const ingestionRow = ingestionRows[0];
            if (ingestionRow === undefined) {
              throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
            }
            if (ingestionRow.version !== input.expectedVersion) {
              throw new IngestionError('INGESTION_VERSION_CONFLICT');
            }

            if (input.chunks.length !== input.embeddings.length) {
              throw new IngestionError('INGESTION_EMBEDDING_INVALID');
            }

            const nextVersion = input.expectedVersion + 1;
            const metadata = metadataParameter(input.metadata);

            for (const [position, chunk] of input.chunks.entries()) {
              const embedding = input.embeddings[position];
              if (embedding === undefined) {
                throw new IngestionError('INGESTION_EMBEDDING_INVALID');
              }

              await tx.$executeRaw`
                INSERT INTO "KnowledgeChunk" (
                  "id",
                  "restaurantId",
                  "documentId",
                  "ingestionId",
                  "version",
                  "chunkIndex",
                  "categoryId",
                  "title",
                  "source",
                  "content",
                  "contentHash",
                  "metadata",
                  "embedding",
                  "createdAt"
                )
                VALUES (
                  ${`chk_${randomUUID()}`},
                  ${input.restaurantId},
                  ${input.documentId},
                  ${input.ingestionId},
                  ${nextVersion},
                  ${chunk.index},
                  ${input.categoryId},
                  ${input.title},
                  ${input.source},
                  ${chunk.content},
                  ${chunk.contentHash},
                  ${metadata}::jsonb,
                  ${toVectorLiteral(embedding)}::vector,
                  ${input.processedAt}
                )
              `;
            }

            const updated = await tx.knowledgeDocumentIngestion.updateMany({
              where: {
                id: input.ingestionId,
                restaurantId: input.restaurantId,
                documentId: input.documentId,
                version: input.expectedVersion,
              },
              data: {
                status: 'COMPLETED',
                version: nextVersion,
                contentHash: input.contentHash,
                embeddingModel: input.embeddingModel,
                embeddingDimensions: input.embeddingDimensions,
                pipelineConfigHash: input.pipelineConfigHash,
                chunkCount: input.chunks.length,
                lastProcessedAt: input.processedAt,
                lastErrorCode: null,
                lastErrorAt: null,
              },
            });

            if (updated.count === 0) {
              throw new IngestionError('INGESTION_VERSION_CONFLICT');
            }

            await tx.knowledgeChunk.deleteMany({
              where: {
                restaurantId: input.restaurantId,
                documentId: input.documentId,
                version: { lt: nextVersion },
              },
            });

            return {
              version: nextVersion,
              chunkCount: input.chunks.length,
            };
          },
          { maxWait: 10_000, timeout: 30_000 },
        );
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async refreshChunkSnapshots(restaurantId, documentId, version, snapshot) {
      try {
        await prisma.knowledgeChunk.updateMany({
          where: { restaurantId, documentId, version },
          data: {
            title: snapshot.title,
            source: snapshot.source,
            categoryId: snapshot.categoryId,
            metadata:
              snapshot.metadata === null || snapshot.metadata === undefined
                ? Prisma.DbNull
                : (JSON.parse(
                    JSON.stringify(snapshot.metadata),
                  ) as Prisma.InputJsonValue),
          },
        });
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },

    async listChunks(restaurantId, documentId, version) {
      try {
        const rows = await prisma.knowledgeChunk.findMany({
          where: {
            restaurantId,
            documentId,
            ...(version === undefined ? {} : { version }),
          },
          orderBy: [{ version: 'asc' }, { chunkIndex: 'asc' }],
          select: chunkSelect,
        });

        return rows.map(toChunkRecord);
      } catch (error) {
        throw asDatabaseError(error) ?? error;
      }
    },
  };
}

-- Knowledge ingestion and chunk storage (RAG milestone).
--
-- Requires the pgvector extension to be installable on the server. The
-- application database and the dedicated test database must both allow
-- CREATE EXTENSION; the migration fails fast otherwise instead of silently
-- skipping vector storage.

CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "KnowledgeIngestionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- The composite unique key is the target of the ingestion/chunk foreign keys,
-- so a chunk cannot reference a document owned by another restaurant.
CREATE UNIQUE INDEX "KnowledgeDocument_restaurantId_id_key" ON "KnowledgeDocument"("restaurantId", "id");

-- CreateTable
CREATE TABLE "KnowledgeDocumentIngestion" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "status" "KnowledgeIngestionStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 0,
    "contentHash" TEXT,
    "embeddingModel" TEXT,
    "embeddingDimensions" INTEGER,
    "pipelineConfigHash" TEXT,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastProcessedAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeDocumentIngestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeChunk" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "ingestionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "categoryId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source" TEXT,
    "content" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "metadata" JSONB,
    "embedding" vector(1536) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocumentIngestion_documentId_key" ON "KnowledgeDocumentIngestion"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocumentIngestion_restaurantId_documentId_key" ON "KnowledgeDocumentIngestion"("restaurantId", "documentId");

-- CreateIndex
CREATE INDEX "KnowledgeDocumentIngestion_restaurantId_status_updatedAt_idx" ON "KnowledgeDocumentIngestion"("restaurantId", "status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeChunk_documentId_version_chunkIndex_key" ON "KnowledgeChunk"("documentId", "version", "chunkIndex");

-- CreateIndex
CREATE INDEX "KnowledgeChunk_restaurantId_documentId_version_idx" ON "KnowledgeChunk"("restaurantId", "documentId", "version");

-- CreateIndex
CREATE INDEX "KnowledgeChunk_restaurantId_categoryId_idx" ON "KnowledgeChunk"("restaurantId", "categoryId");

-- Vector index for future semantic retrieval. Cosine distance matches the
-- normalized vectors produced by the ingestion pipeline. The index is created
-- here, before retrieval is implemented, so the retrieval milestone inherits a
-- verified schema.
CREATE INDEX "KnowledgeChunk_embedding_hnsw_idx" ON "KnowledgeChunk" USING hnsw ("embedding" vector_cosine_ops);

-- AddForeignKey
ALTER TABLE "KnowledgeDocumentIngestion" ADD CONSTRAINT "KnowledgeDocumentIngestion_restaurantId_documentId_fkey" FOREIGN KEY ("restaurantId", "documentId") REFERENCES "KnowledgeDocument"("restaurantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_restaurantId_documentId_fkey" FOREIGN KEY ("restaurantId", "documentId") REFERENCES "KnowledgeDocument"("restaurantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_ingestionId_fkey" FOREIGN KEY ("ingestionId") REFERENCES "KnowledgeDocumentIngestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The composite category key prevents cross-restaurant category assignment
-- even if service validation is bypassed.
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_restaurantId_categoryId_fkey" FOREIGN KEY ("restaurantId", "categoryId") REFERENCES "KnowledgeCategory"("restaurantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

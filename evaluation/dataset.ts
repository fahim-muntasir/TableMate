import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SEED_RESTAURANTS } from '../prisma/seed-data.js';
import { DEFAULT_CHUNKING_OPTIONS } from '../src/domain/ingestion.js';
import { chunkKnowledgeText } from '../src/services/chunking.service.js';
import {
  evaluationDatasetSchema,
  type EvaluationDataset,
  type EvaluationQuestion,
} from './domain.js';
import { containsNormalized } from './text.js';

export const DEFAULT_DATASET_PATH = fileURLToPath(
  new URL('./data/rag-eval.v1.json', import.meta.url),
);

export interface LoadedDataset {
  readonly dataset: EvaluationDataset;
  readonly raw: string;
  readonly sha256: string;
}

export interface DatasetCounts {
  readonly restaurants: Readonly<Record<string, number>>;
  readonly scenarios: Readonly<Record<string, number>>;
  readonly topics: Readonly<Record<string, number>>;
}

export interface SeedGroundingIssue {
  readonly questionId: string;
  readonly message: string;
}

export function loadEvaluationDataset(
  path: string = DEFAULT_DATASET_PATH,
): LoadedDataset {
  const raw = readFileSync(path, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  const dataset = evaluationDatasetSchema.parse(parsed);

  return {
    dataset,
    raw,
    sha256: createHash('sha256').update(raw).digest('hex'),
  };
}

export function datasetCounts(dataset: EvaluationDataset): DatasetCounts {
  const restaurants: Record<string, number> = {};
  const scenarios: Record<string, number> = {};
  const topics: Record<string, number> = {};

  for (const question of dataset.questions) {
    restaurants[question.restaurantId] =
      (restaurants[question.restaurantId] ?? 0) + 1;
    scenarios[question.scenario] = (scenarios[question.scenario] ?? 0) + 1;
    for (const topic of question.topics) {
      topics[topic] = (topics[topic] ?? 0) + 1;
    }
  }

  return { restaurants, scenarios, topics };
}

export function questionsForRestaurant(
  dataset: EvaluationDataset,
  restaurantId: string | undefined,
): readonly EvaluationQuestion[] {
  if (restaurantId === undefined) {
    return dataset.questions;
  }

  return dataset.questions.filter(
    (question) => question.restaurantId === restaurantId,
  );
}

/**
 * Proves that expected facts and document keys refer to real seeded knowledge.
 * This catches dataset drift without a database, provider, or model call.
 */
export function validateDatasetAgainstSeed(
  dataset: EvaluationDataset,
): readonly SeedGroundingIssue[] {
  const seed = new Map<
    string,
    Map<string, { readonly content: string; readonly chunks: readonly string[] }>
  >();

  for (const restaurant of SEED_RESTAURANTS) {
    const documents = new Map<
      string,
      { readonly content: string; readonly chunks: readonly string[] }
    >();
    for (const document of restaurant.documents) {
      documents.set(document.key, {
        content: document.content,
        chunks: chunkKnowledgeText(document.content, DEFAULT_CHUNKING_OPTIONS).map(
          (chunk) => chunk.content,
        ),
      });
    }
    seed.set(restaurant.id, documents);
  }

  const issues: SeedGroundingIssue[] = [];

  for (const question of dataset.questions) {
    const documents = seed.get(question.restaurantId);
    if (documents === undefined) {
      issues.push({
        questionId: question.id,
        message: `restaurant "${question.restaurantId}" does not exist in the seed`,
      });
      continue;
    }

    for (const documentKey of question.expectedDocumentKeys) {
      if (!documents.has(documentKey)) {
        issues.push({
          questionId: question.id,
          message: `expected document "${documentKey}" does not exist for "${question.restaurantId}"`,
        });
      }
    }

    if (question.expectedChunkIndexes !== undefined) {
      const documentKey = question.expectedDocumentKeys[0];
      const document = documentKey === undefined ? undefined : documents.get(documentKey);

      if (document !== undefined) {
        for (const index of question.expectedChunkIndexes) {
          if (index >= document.chunks.length) {
            issues.push({
              questionId: question.id,
              message: `expected chunk index ${index} exceeds the ${document.chunks.length} chunk(s) in "${documentKey}"`,
            });
          }
        }
      }
    }

    for (const fact of question.expectedFacts) {
      const matchingDocuments = question.expectedDocumentKeys
        .map((key) => documents.get(key))
        .filter(
          (document): document is { readonly content: string; readonly chunks: readonly string[] } =>
            document !== undefined,
        )
        .filter((document) => containsNormalized(document.content, fact.text));

      if (matchingDocuments.length === 0) {
        issues.push({
          questionId: question.id,
          message: `expected fact "${fact.text}" does not appear in the expected document(s)`,
        });
        continue;
      }

      if (question.expectedChunkIndexes !== undefined) {
        const factInExpectedChunk = matchingDocuments.some((document) =>
          question.expectedChunkIndexes?.some((index) =>
            containsNormalized(document.chunks[index] ?? '', fact.text),
          ),
        );
        if (!factInExpectedChunk) {
          issues.push({
            questionId: question.id,
            message: `expected fact "${fact.text}" is not in the expected chunk index(es)`,
          });
        }
      }
    }

    for (const forbidden of question.forbiddenFacts) {
      const forbiddenInExpectedDocument = question.expectedDocumentKeys.some((key) => {
        const document = documents.get(key);
        return document !== undefined && containsNormalized(document.content, forbidden);
      });
      if (forbiddenInExpectedDocument) {
        issues.push({
          questionId: question.id,
          message: `forbidden fact "${forbidden}" also appears in the expected document(s)`,
        });
      }
    }
  }

  return issues;
}

export const REQUIRED_SCENARIOS = [
  'answerable',
  'unanswerable',
  'cross_restaurant',
  'ambiguous',
  'multi_document',
] as const;

export const REQUIRED_TOPICS = [
  'restaurant_information',
  'hours',
  'policies',
  'food_preparation',
  'ingredients_allergens',
  'dietary',
  'delivery_takeaway',
  'cancellation_refunds',
  'promotions',
  'general',
  'missing_information',
] as const;

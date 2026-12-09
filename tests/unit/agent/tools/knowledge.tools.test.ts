import { describe, expect, it } from 'vitest';
import {
  createKnowledgeTools,
  searchRestaurantKnowledgeParameters,
} from '../../../../src/agent/tools/knowledge.tools.js';
import type { ToolResult } from '../../../../src/agent/tools/result.js';
import { DatabaseError } from '../../../../src/db/errors.js';
import { DomainError } from '../../../../src/domain/errors.js';
import {
  RetrievalError,
  type RetrievedKnowledgeChunk,
} from '../../../../src/domain/retrieval.js';
import type { KnowledgeRetrievalService } from '../../../../src/services/knowledge-retrieval.service.js';

const RESTAURANT = 'tablemate_bistro';

const CHUNK: RetrievedKnowledgeChunk = {
  chunkId: 'chunk_1',
  content: 'Dress code is smart casual.',
  similarity: 0.91234,
  restaurantId: RESTAURANT,
  documentId: 'doc_dress_code',
  documentKey: 'dress_code',
  documentTitle: 'Dress code',
  categoryId: 'category_policies',
  categoryKey: 'policies',
  categoryName: 'Policies',
  source: 'guest-policy',
  chunkIndex: 0,
  version: 2,
  metadata: { source: 'guest-policy', language: 'en' },
};

interface SearchCall {
  readonly restaurantId: string;
  readonly query: string;
  readonly options: unknown;
}

type SearchImplementation = () => Promise<readonly RetrievedKnowledgeChunk[]>;

function createHarness(search: SearchImplementation = async () => [CHUNK]) {
  const calls: SearchCall[] = [];
  const retrievalService: KnowledgeRetrievalService = {
    async search(restaurantId, query, options) {
      calls.push({ restaurantId, query, options });
      return search();
    },
  };
  const tools = createKnowledgeTools({
    retrievalService,
    restaurantId: RESTAURANT,
  });

  return { tools, calls };
}

type ExecutableTool = {
  execute(
    input: never,
    options: {
      toolCallId: string;
      messages: unknown[];
      context: Record<string, never>;
    },
  ): unknown;
};

async function invoke(
  tool: unknown,
  args: unknown,
): Promise<ToolResult<Record<string, unknown>>> {
  const parsed = searchRestaurantKnowledgeParameters.safeParse(args);
  if (!parsed.success) {
    throw new Error('Test attempted to invoke a tool with invalid input');
  }

  const executable = tool as ExecutableTool;
  return (await executable.execute(parsed.data as never, {
    toolCallId: 'test_tool_call',
    messages: [],
    context: {},
  })) as ToolResult<Record<string, unknown>>;
}

describe('search_restaurant_knowledge tool', () => {
  it('rejects tenant, budget, limit, and threshold fields from the model', () => {
    for (const args of [
      { query: 'dress code', restaurantId: 'spice_garden' },
      { query: 'dress code', topK: 50 },
      { query: 'dress code', minSimilarity: 0 },
      { query: 'dress code', maxPriceCents: 30000 },
      { query: 'dress code', metadataFilters: { source: 'guest-policy' } },
    ]) {
      expect(searchRestaurantKnowledgeParameters.safeParse(args).success).toBe(
        false,
      );
    }
  });

  it('validates query bounds and the optional category key slug', () => {
    expect(searchRestaurantKnowledgeParameters.safeParse({ query: '  ' }).success).toBe(false);
    expect(
      searchRestaurantKnowledgeParameters.safeParse({
        query: 'x'.repeat(1_001),
      }).success,
    ).toBe(false);
    expect(
      searchRestaurantKnowledgeParameters.safeParse({
        query: 'allergens',
        categoryKey: 'Ingredients Allergens',
      }).success,
    ).toBe(false);
    expect(
      searchRestaurantKnowledgeParameters.safeParse({
        query: 'allergens',
        categoryKey: 'ingredients_allergens',
      }).success,
    ).toBe(true);
  });

  it('searches with the trusted restaurant and no model-supplied tenant', async () => {
    const { tools, calls } = createHarness();

    await invoke(tools.search_restaurant_knowledge, {
      query: '  what is the dress code  ',
    });

    expect(calls).toEqual([
      { restaurantId: RESTAURANT, query: 'what is the dress code', options: undefined },
    ]);
  });

  it('forwards an explicit category key', async () => {
    const { tools, calls } = createHarness();

    await invoke(tools.search_restaurant_knowledge, {
      query: 'are pets allowed',
      categoryKey: 'policies',
    });

    expect(calls[0]?.options).toEqual({ categoryKey: 'policies' });
  });

  it('maps chunks to a structured, source-bearing result', async () => {
    const { tools } = createHarness();

    const result = await invoke(tools.search_restaurant_knowledge, {
      query: 'dress code',
    });

    expect(result).toEqual({
      ok: true,
      data: {
        count: 1,
        results: [
          {
            documentId: 'doc_dress_code',
            documentKey: 'dress_code',
            title: 'Dress code',
            categoryKey: 'policies',
            categoryName: 'Policies',
            source: 'guest-policy',
            chunkIndex: 0,
            similarity: 0.9123,
            content: 'Dress code is smart casual.',
          },
        ],
      },
    });
    expect(JSON.stringify(result)).not.toContain(RESTAURANT);
  });

  it('returns an explicit empty result rather than inventing knowledge', async () => {
    const { tools } = createHarness(async () => []);

    const result = await invoke(tools.search_restaurant_knowledge, {
      query: 'do you have a rooftop',
    });

    expect(result).toEqual({ ok: true, data: { count: 0, results: [] } });
  });

  it('keeps domain validation and category errors safe', async () => {
    const { tools } = createHarness(async () => {
      throw new DomainError('KNOWLEDGE_CATEGORY_NOT_FOUND');
    });

    const result = await invoke(tools.search_restaurant_knowledge, {
      query: 'pets',
      categoryKey: 'unknown_category',
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'KNOWLEDGE_CATEGORY_NOT_FOUND',
        message: 'That knowledge category does not exist for this restaurant.',
        retryable: false,
      },
    });
  });

  it('maps provider failures to a safe retryable knowledge error', async () => {
    const { tools } = createHarness(async () => {
      throw new RetrievalError('RETRIEVAL_EMBEDDING_FAILED');
    });

    const result = await invoke(tools.search_restaurant_knowledge, {
      query: 'allergens',
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'KNOWLEDGE_RETRIEVAL_FAILED',
        message: 'Restaurant knowledge is unavailable right now.',
        retryable: true,
      },
    });
    expect(JSON.stringify(result)).not.toContain('provider');
  });

  it('maps configuration mismatches to a non-retryable knowledge error', async () => {
    const { tools } = createHarness(async () => {
      throw new RetrievalError('RETRIEVAL_EMBEDDING_MISMATCH');
    });

    const result = await invoke(tools.search_restaurant_knowledge, {
      query: 'allergens',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'KNOWLEDGE_RETRIEVAL_FAILED', retryable: false },
    });
  });

  it('hides database and unexpected details behind the internal error', async () => {
    for (const failure of [
      new DatabaseError(),
      new Error('postgres://secret-host/tablemate failed at C:\\src\\db.ts'),
    ]) {
      const { tools } = createHarness(async () => {
        throw failure;
      });

      const result = await invoke(tools.search_restaurant_knowledge, {
        query: 'allergens',
      });

      expect(result).toMatchObject({
        ok: false,
        error: { code: 'INTERNAL_ERROR', retryable: true },
      });
      expect(JSON.stringify(result)).not.toContain('C:');
      expect(JSON.stringify(result)).not.toContain('secret-host');
    }
  });
});

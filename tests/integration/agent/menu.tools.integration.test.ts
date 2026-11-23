import { Agent, Runner } from '@openai/agents';
import {
  ScriptedModel,
  assistantMessage,
  functionCall,
  type ScriptedModelInput,
} from '@openai/agents/testing';
import { describe, expect, it } from 'vitest';
import {
  createMenuTools,
  type AvailabilityData,
  type FilterMenuData,
  type MenuItemDetail,
  type MenuListData,
  type ToolResult,
} from '../../../src/agent/tools/index.js';
import { createMenuService } from '../../../src/services/menu.service.js';

/**
 * Integration coverage: the tools run inside a real SDK `Runner` with a
 * deterministic scripted model. No live model or API key is involved.
 */

const tools = createMenuTools({ menuService: createMenuService() });

type ToolOutputItem = {
  readonly type: string;
  readonly output?: unknown;
};

function collectToolResults(
  items: readonly ToolOutputItem[],
): ToolResult<unknown>[] {
  return items
    .filter((item) => item.type === 'tool_call_output_item')
    .map((item) => {
      const output = item.output;

      return typeof output === 'string'
        ? (JSON.parse(output) as ToolResult<unknown>)
        : (output as ToolResult<unknown>);
    });
}

function expectSuccess<T>(result: ToolResult<unknown> | undefined): T {
  expect(result?.ok).toBe(true);

  if (result === undefined || !result.ok) {
    throw new Error('Expected a successful tool result');
  }

  return result.data as T;
}

function expectFailure(
  result: ToolResult<unknown> | undefined,
  code: string,
): void {
  expect(result?.ok).toBe(false);

  if (result === undefined || result.ok) {
    throw new Error('Expected a tool error envelope');
  }

  expect(result.error.code).toBe(code);
  expect(result.error.message.length).toBeGreaterThan(0);
}

async function runScripted(
  steps: readonly ScriptedModelInput[],
  input = 'Please help me choose something to eat.',
) {
  const model = new ScriptedModel(steps);
  const agent = new Agent({
    name: 'TableMate Waiter',
    instructions: 'Test-only instructions. Use the provided tools when useful.',
    tools: [
      tools.getMenu,
      tools.getMenuItem,
      tools.filterMenu,
      tools.checkAvailability,
    ],
    model,
  });
  const runner = new Runner({ tracingDisabled: true });
  const result = await runner.run(agent, input);

  model.assertComplete();

  return { result, model };
}

describe('menu tools inside the agent runner', () => {
  it('executes filter_menu and returns backend-filtered candidates', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'filter_menu',
          { vegetarian: true, maxPriceCents: 30000 },
          { callId: 'call_filter_1' },
        ),
      ],
      [assistantMessage('Here are the vegetarian options within budget.')],
    ]);

    const results = collectToolResults(result.newItems);

    expect(results).toHaveLength(1);

    const data = expectSuccess<FilterMenuData>(results[0]);

    expect(data.count).toBeGreaterThan(0);
    expect(data.count).toBe(data.items.length);
    expect(
      data.items.every(
        (item) =>
          item.dietaryTags.includes('vegetarian') &&
          item.priceCents <= 30000,
      ),
    ).toBe(true);
    expect(data.appliedFilters).toEqual({
      maxPriceCents: 30000,
      spicy: null,
      vegetarian: true,
      excludedIngredients: [],
    });
    expect(result.finalOutput).toBe(
      'Here are the vegetarian options within budget.',
    );
  });

  it('executes get_menu with a category filter', async () => {
    const { result } = await runScripted([
      [functionCall('get_menu', { category: 'desserts' }, { callId: 'call_menu_1' })],
      [assistantMessage('These are the desserts.')],
    ]);

    const data = expectSuccess<MenuListData>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.count).toBe(4);
    expect(data.items.every((item) => item.category === 'desserts')).toBe(true);
  });

  it('executes get_menu_item for a known item', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'get_menu_item',
          { menuItemId: 'palak_paneer' },
          { callId: 'call_item_1' },
        ),
      ],
      [assistantMessage('Palak Paneer is vegetarian.')],
    ]);

    const data = expectSuccess<{ item: MenuItemDetail }>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.item.menuItemId).toBe('palak_paneer');
    expect(data.item.priceCents).toBe(38000);
    expect(data.item.isVegetarian).toBe(true);
  });

  it('returns a safe error envelope for an unknown item ID', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'get_menu_item',
          { menuItemId: 'not_a_dish' },
          { callId: 'call_item_missing' },
        ),
      ],
      [assistantMessage('I could not find that dish.')],
    ]);

    expectFailure(
      collectToolResults(result.newItems)[0],
      'MENU_ITEM_NOT_FOUND',
    );
    expect(result.finalOutput).toBe('I could not find that dish.');
  });

  it('returns a safe error envelope for schema-invalid arguments', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'filter_menu',
          { maxPriceCents: -5 },
          { callId: 'call_filter_invalid' },
        ),
      ],
      [assistantMessage('That budget is not valid.')],
    ]);

    expectFailure(
      collectToolResults(result.newItems)[0],
      'VALIDATION_ERROR',
    );
  });

  it('executes check_availability for an out-of-stock item', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'check_availability',
          { menuItemId: 'mutton_kacchi' },
          { callId: 'call_availability_1' },
        ),
      ],
      [assistantMessage('That dish is currently unavailable.')],
    ]);

    const data = expectSuccess<AvailabilityData>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.available).toBe(false);
    expect(data.stockQuantity).toBe(0);
    expect(data.priceCents).toBe(68000);
    expect(data.currency).toBe('BDT');
  });

  it('executes check_availability for an available item', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'check_availability',
          { menuItemId: 'chicken_biryani' },
          { callId: 'call_availability_2' },
        ),
      ],
      [assistantMessage('That dish is available.')],
    ]);

    const data = expectSuccess<AvailabilityData>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.available).toBe(true);
    expect(data.stockQuantity).toBeGreaterThan(0);
    expect(data.priceCents).toBe(48000);
  });

  it('applies several filters together through the runner', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'filter_menu',
          {
            vegetarian: true,
            maxPriceCents: 20000,
            excludedIngredients: ['milk'],
          },
          { callId: 'call_filter_combined' },
        ),
      ],
      [assistantMessage('Here are the matching dishes.')],
    ]);

    const data = expectSuccess<FilterMenuData>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.items.map((item) => item.menuItemId)).toEqual([
      'beguni',
      'vegetable_samosa',
      'chocolate_brownie',
      'fruit_platter',
      'fresh_watermelon_juice',
      'lemon_iced_tea',
    ]);
    expect(data.appliedFilters.excludedIngredients).toEqual(['milk']);
  });

  it('returns an empty successful result through the runner', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'filter_menu',
          { vegetarian: true, spicy: true },
          { callId: 'call_filter_empty' },
        ),
      ],
      [assistantMessage('Nothing matches both preferences.')],
    ]);

    const data = expectSuccess<FilterMenuData>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.count).toBe(0);
    expect(data.items).toEqual([]);
  });

  it('accepts strict-schema nulls for omitted optional filters', async () => {
    const { result } = await runScripted([
      [
        functionCall(
          'filter_menu',
          {
            maxPriceCents: null,
            spicy: true,
            vegetarian: null,
            excludedIngredients: null,
          },
          { callId: 'call_filter_nulls' },
        ),
      ],
      [assistantMessage('Here are the spicy dishes.')],
    ]);

    const data = expectSuccess<FilterMenuData>(
      collectToolResults(result.newItems)[0],
    );

    expect(data.count).toBe(5);
    expect(data.appliedFilters).toEqual({
      maxPriceCents: null,
      spicy: true,
      vegetarian: null,
      excludedIngredients: [],
    });
  });

  it('returns a controlled message for malformed JSON arguments', async () => {
    const { result } = await runScripted([
      [functionCall('get_menu', '{not valid json', { callId: 'call_bad_json' })],
      [assistantMessage('Let me try that again.')],
    ]);

    const output = result.newItems.find(
      (item) => item.type === 'tool_call_output_item',
    )?.output;

    expect(output).toBe(
      'An error occurred while parsing tool arguments. Please try again with valid JSON.',
    );
    expect(String(output)).not.toMatch(/[A-Za-z]:\\|\/src\/|node_modules/);
  });
});

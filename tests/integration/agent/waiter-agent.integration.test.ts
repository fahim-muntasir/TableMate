import {
  ScriptedModel,
  assistantMessage,
  functionCall,
  type ScriptedModelInput,
} from '@openai/agents/testing';
import { describe, expect, it } from 'vitest';
import { WAITER_INSTRUCTIONS } from '../../../src/agent/instructions.js';
import {
  createWaiterRunner,
  type WaiterTurnResult,
} from '../../../src/agent/runner.js';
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
 * Agent behavior tests use a real SDK Runner with a scripted model. They never
 * call a live model and never require an API key.
 */

const tools = Object.values(
  createMenuTools({ menuService: createMenuService() }),
);

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createRunner(steps: readonly ScriptedModelInput[]) {
  const model = new ScriptedModel(steps);
  let turn = 0;
  const runner = createWaiterRunner({
    tools,
    model,
    createTurnId: () => {
      turn += 1;
      return `turn_test_${turn}`;
    },
  });

  return { runner, model };
}

function expectText(result: WaiterTurnResult): string {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Expected a successful turn, received ${result.code}`);
  }

  return result.text;
}

function firstModelCall(model: ScriptedModel) {
  const call = model.calls[0];

  if (call === undefined) {
    throw new Error('Expected at least one model call');
  }

  return call;
}

function requestItems(model: ScriptedModel): unknown[] {
  return model.calls.flatMap((call) =>
    Array.isArray(call.request.input) ? call.request.input : [],
  );
}

function functionCalls(model: ScriptedModel): JsonObject[] {
  return requestItems(model).filter(
    (item): item is JsonObject =>
      isJsonObject(item) && item['type'] === 'function_call',
  );
}

function toolOutputs(model: ScriptedModel): ToolResult<unknown>[] {
  return requestItems(model)
    .filter((item): item is JsonObject => isJsonObject(item))
    .filter((item) =>
      ['function_call_output', 'function_call_result'].includes(
        String(item['type']),
      ),
    )
    .map((item) => {
      const output = item['output'];
      const outputText = isJsonObject(output) ? output['text'] : output;
      const parsed: unknown =
        typeof outputText === 'string' ? JSON.parse(outputText) : outputText;

      if (!isJsonObject(parsed) || typeof parsed['ok'] !== 'boolean') {
        throw new Error('Expected a tool result envelope');
      }

      return parsed as unknown as ToolResult<unknown>;
    });
}

function expectSuccessData<T>(result: ToolResult<unknown> | undefined): T {
  expect(result?.ok).toBe(true);

  if (result === undefined || !result.ok) {
    throw new Error('Expected a successful tool result');
  }

  return result.data as T;
}

function expectFailureCode(
  result: ToolResult<unknown> | undefined,
  code: string,
): void {
  expect(result?.ok).toBe(false);

  if (result === undefined || result.ok) {
    throw new Error('Expected a tool error envelope');
  }

  expect(result.error.code).toBe(code);
}

function parseArguments(call: JsonObject): JsonObject {
  const raw = call['arguments'];

  if (typeof raw !== 'string') {
    throw new Error('Expected JSON-encoded tool arguments');
  }

  const parsed: unknown = JSON.parse(raw);

  if (!isJsonObject(parsed)) {
    throw new Error('Expected tool arguments to be an object');
  }

  return parsed;
}

describe('TableMate Restaurant Waiter behavior', () => {
  it('retrieves the menu before answering a menu question', async () => {
    const { runner, model } = createRunner([
      [functionCall('get_menu', {}, { callId: 'call_menu_1' })],
      [
        assistantMessage(
          'We have starters, mains, desserts, and drinks. What sounds good?',
        ),
      ],
    ]);

    const text = expectText(await runner.runTurn("What's on the menu?"));

    expect(text).toContain('starters');
    expect(model.calls).toHaveLength(2);

    const firstCall = firstModelCall(model);
    expect(firstCall.request.systemInstructions).toBe(WAITER_INSTRUCTIONS);

    const exposedTools = firstCall.request.tools
      .filter((tool) => tool.type === 'function')
      .map((tool) => tool.name)
      .sort();

    expect(exposedTools).toEqual([
      'check_availability',
      'filter_menu',
      'get_menu',
      'get_menu_item',
    ]);

    const calls = functionCalls(model);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.['name']).toBe('get_menu');
    expect(parseArguments(calls[0] ?? {})).toEqual({});

    const menu = expectSuccessData<MenuListData>(toolOutputs(model)[0]);
    expect(menu.count).toBe(22);
    expect(menu.items.map((item) => item.menuItemId)).not.toContain(
      'mutton_kacchi',
    );

    model.assertComplete();
  });

  it('uses backend details when answering an item question', async () => {
    const { runner, model } = createRunner([
      [
        functionCall(
          'get_menu_item',
          { menuItemId: 'palak_paneer' },
          { callId: 'call_item_1' },
        ),
      ],
      [assistantMessage('Palak Paneer is listed at BDT 380.00.')],
    ]);

    const text = expectText(await runner.runTurn('Tell me about palak paneer.'));

    expect(text).toContain('380.00');

    const call = functionCalls(model)[0];
    expect(call?.['name']).toBe('get_menu_item');
    expect(parseArguments(call ?? {})).toEqual({
      menuItemId: 'palak_paneer',
    });

    const details = expectSuccessData<{ item: MenuItemDetail }>(
      toolOutputs(model)[0],
    );
    expect(details.item.priceCents).toBe(38000);
    expect(details.item.currency).toBe('BDT');

    model.assertComplete();
  });

  it('recommends food through filter_menu with customer preferences', async () => {
    const { runner, model } = createRunner([
      [
        functionCall(
          'filter_menu',
          { vegetarian: true, maxPriceCents: 40000 },
          { callId: 'call_filter_1' },
        ),
      ],
      [
        assistantMessage(
          'These vegetarian dishes are within your budget, based on the menu.',
        ),
      ],
    ]);

    const text = expectText(
      await runner.runTurn('I want vegetarian food under BDT 400 per item.'),
    );

    expect(text).toMatch(/vegetarian/i);

    const call = functionCalls(model)[0];
    expect(call?.['name']).toBe('filter_menu');
    expect(parseArguments(call ?? {})).toEqual({
      vegetarian: true,
      maxPriceCents: 40000,
    });

    const filtered = expectSuccessData<FilterMenuData>(
      toolOutputs(model)[0],
    );
    expect(filtered.items.length).toBeGreaterThan(0);
    expect(
      filtered.items.every(
        (item) =>
          item.dietaryTags.includes('vegetarian') &&
          item.priceCents <= 40000,
      ),
    ).toBe(true);

    model.assertComplete();
  });

  it('filters an allergen and includes the limited-data disclaimer', async () => {
    const { runner, model } = createRunner([
      [
        functionCall(
          'filter_menu',
          { excludedIngredients: ['peanut'] },
          { callId: 'call_allergen_filter' },
        ),
      ],
      [
        assistantMessage(
          'I recommend these options based on the menu data. Our allergen information is limited mock data, so please check with restaurant staff before ordering.',
        ),
      ],
    ]);

    const text = expectText(
      await runner.runTurn('I have a peanut allergy. What can I eat?'),
    );

    expect(text).toMatch(/recommend/i);
    expect(text).toMatch(/limited mock data/i);
    expect(text).toMatch(/staff/i);

    const call = functionCalls(model)[0];
    expect(call?.['name']).toBe('filter_menu');
    expect(parseArguments(call ?? {})).toEqual({
      excludedIngredients: ['peanut'],
    });

    const filtered = expectSuccessData<FilterMenuData>(toolOutputs(model)[0]);
    expect(filtered.appliedFilters.excludedIngredients).toEqual(['peanut']);
    expect(
      filtered.items.map((item) => item.menuItemId),
    ).toEqual(
      createMenuService()
        .listMenu({ availableOnly: true, excludedIngredients: ['peanut'] })
        .items.map((item) => item.id),
    );

    model.assertComplete();
  });

  it('checks availability before discussing an unavailable item', async () => {
    const { runner, model } = createRunner([
      [
        functionCall(
          'check_availability',
          { menuItemId: 'mutton_kacchi' },
          { callId: 'call_availability_1' },
        ),
      ],
      [assistantMessage('That dish is not available right now.')],
    ]);

    const text = expectText(
      await runner.runTurn('Do you have mutton kacchi?'),
    );

    expect(text).toMatch(/not available/i);

    const call = functionCalls(model)[0];
    expect(call?.['name']).toBe('check_availability');
    expect(parseArguments(call ?? {})).toEqual({
      menuItemId: 'mutton_kacchi',
    });

    const availability = expectSuccessData<AvailabilityData>(
      toolOutputs(model)[0],
    );
    expect(availability.available).toBe(false);
    expect(availability.stockQuantity).toBe(0);

    model.assertComplete();
  });

  it('asks a clarifying question and uses conversation memory on the next turn', async () => {
    const { runner, model } = createRunner([
      [assistantMessage('Is your budget per item or for the whole meal?')],
      [
        functionCall(
          'filter_menu',
          { vegetarian: true, maxPriceCents: 40000 },
          { callId: 'call_filter_2' },
        ),
      ],
      [assistantMessage('Here are vegetarian dishes within that budget.')],
    ]);

    const first = expectText(
      await runner.runTurn('I want something vegetarian.'),
    );
    expect(first).toMatch(/per item|whole meal/i);
    expect(model.calls).toHaveLength(1);

    const second = expectText(await runner.runTurn('Per item, under BDT 400.'));
    expect(second).toMatch(/vegetarian/i);

    expect(model.calls).toHaveLength(3);
    expect(JSON.stringify(model.calls[1]?.request.input)).toContain(
      'whole meal',
    );

    const call = functionCalls(model)[0];
    expect(call?.['name']).toBe('filter_menu');
    expect(parseArguments(call ?? {})).toEqual({
      vegetarian: true,
      maxPriceCents: 40000,
    });

    model.assertComplete();
  });

  it('explains a tool error without pretending it succeeded', async () => {
    const { runner, model } = createRunner([
      [
        functionCall(
          'get_menu_item',
          { menuItemId: 'not_a_dish' },
          { callId: 'call_item_missing' },
        ),
      ],
      [
        assistantMessage(
          "I couldn't find that dish. Would you like to see the menu instead?",
        ),
      ],
    ]);

    const text = expectText(
      await runner.runTurn('Tell me about not_a_dish.'),
    );

    expect(text).toMatch(/couldn't find/i);
    expect(text).not.toMatch(/success|added|placed/i);

    const output = toolOutputs(model)[0];
    expectFailureCode(output, 'MENU_ITEM_NOT_FOUND');

    model.assertComplete();
  });

  it('rejects a tool that is outside the registered agent tools', async () => {
    const { runner, model } = createRunner([
      [
        functionCall(
          'place_order',
          { draftId: 'draft_x' },
          { callId: 'call_place_unknown' },
        ),
      ],
    ]);

    const result = await runner.runTurn('Place my order now.');

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.code).toBe('MODEL_BEHAVIOR');
      expect(result.text).not.toMatch(
        /[A-Za-z]:\\|\/src\/|node_modules|sk-[A-Za-z0-9]{8,}/,
      );
    }

    const exposedTools = firstModelCall(model).request.tools
      .filter((tool) => tool.type === 'function')
      .map((tool) => tool.name);

    expect(exposedTools).not.toContain('place_order');
    model.assertComplete();
  });
});

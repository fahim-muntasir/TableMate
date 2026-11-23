import { Agent } from '@openai/agents';
import { describe, expect, it } from 'vitest';
import {
  WAITER_AGENT_NAME,
  createWaiterAgent,
} from '../../../src/agent/waiter-agent.js';
import { WAITER_INSTRUCTIONS } from '../../../src/agent/instructions.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import { createMenuService } from '../../../src/services/menu.service.js';

const tools = Object.values(
  createMenuTools({ menuService: createMenuService() }),
);

describe('createWaiterAgent', () => {
  it('creates the single agent with the approved name and instructions', () => {
    const agent = createWaiterAgent({ tools });

    expect(agent.name).toBe('TableMate Restaurant Waiter');
    expect(agent.name).toBe(WAITER_AGENT_NAME);
    expect(agent.instructions).toBe(WAITER_INSTRUCTIONS);
  });

  it('registers exactly the four menu tools', () => {
    const agent = createWaiterAgent({ tools });

    expect(agent.tools.map((tool) => tool.name).sort()).toEqual([
      'check_availability',
      'filter_menu',
      'get_menu',
      'get_menu_item',
    ]);
  });

  it('omits the model when none is configured', () => {
    const agent = createWaiterAgent({ tools });

    expect(agent.model).toBe(Agent.DEFAULT_MODEL_PLACEHOLDER);
    expect(agent.model).not.toMatch(/gpt-/i);
  });

  it('passes a configured model through without hardcoding it', () => {
    const agent = createWaiterAgent({
      tools,
      model: 'test-model-from-env',
    });

    expect(agent.model).toBe('test-model-from-env');
  });

  it('does not mutate the supplied tool list', () => {
    const input = [...tools];
    createWaiterAgent({ tools: input });

    expect(input).toHaveLength(4);
  });
});

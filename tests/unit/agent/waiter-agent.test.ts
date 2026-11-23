import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterAgent, WAITER_AGENT_NAME } from '../../../src/agent/waiter-agent.js';
import { WAITER_INSTRUCTIONS } from '../../../src/agent/instructions.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import { createMenuService } from '../../../src/services/menu.service.js';

describe('createWaiterAgent', () => {
  it('creates one Gemini tool-loop agent with the restaurant instructions and registered menu tools', () => {
    const model = new MockLanguageModelV4();
    const agent = createWaiterAgent({
      tools: createMenuTools({ menuService: createMenuService() }),
      model,
    });

    expect(agent.id).toBe(WAITER_AGENT_NAME);
    expect(WAITER_AGENT_NAME).toBe('TableMate Restaurant Waiter');
    expect(agent.tools).toHaveProperty('get_menu');
    expect(agent.tools).toHaveProperty('get_menu_item');
    expect(agent.tools).toHaveProperty('filter_menu');
    expect(agent.tools).toHaveProperty('check_availability');
    expect(WAITER_INSTRUCTIONS).toContain('Never invent');
  });
});

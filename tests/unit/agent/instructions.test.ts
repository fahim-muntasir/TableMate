import { describe, expect, it } from 'vitest';
import { WAITER_INSTRUCTIONS } from '../../../src/agent/instructions.js';

describe('waiter instructions', () => {
  it('is a non-empty exported string', () => {
    expect(typeof WAITER_INSTRUCTIONS).toBe('string');
    expect(WAITER_INSTRUCTIONS.trim().length).toBeGreaterThan(200);
  });

  it('identifies the agent and restaurant', () => {
    expect(WAITER_INSTRUCTIONS).toContain('TableMate');
    expect(WAITER_INSTRUCTIONS).toContain('TableMate Bistro');
  });

  it('requires the model to use tools for authoritative facts', () => {
    expect(WAITER_INSTRUCTIONS).toMatch(/Before you state any menu fact/i);
    expect(WAITER_INSTRUCTIONS).toMatch(/Never invent/i);
    expect(WAITER_INSTRUCTIONS).toMatch(/Do not perform operations outside/i);
    expect(WAITER_INSTRUCTIONS).toMatch(/distinguish confirmed facts/i);
  });

  it('requires availability checks before availability claims', () => {
    expect(WAITER_INSTRUCTIONS).toMatch(
      /Never claim an item is available unless check_availability returned/i,
    );
  });

  it('requires dietary and allergen care', () => {
    expect(WAITER_INSTRUCTIONS).toMatch(/Never ignore an explicit restriction/i);
    expect(WAITER_INSTRUCTIONS).toMatch(/Never guarantee that a dish is safe/i);
    expect(WAITER_INSTRUCTIONS).toMatch(/limited mock data/i);
  });

  it('requires honest handling of tool failures', () => {
    expect(WAITER_INSTRUCTIONS).toMatch(
      /do not pretend the operation succeeded/i,
    );
  });

  it('asks for clarification when a request is ambiguous', () => {
    expect(WAITER_INSTRUCTIONS).toMatch(/ask one short clarifying question/i);
    expect(WAITER_INSTRUCTIONS).toMatch(/at most one clarifying question/i);
  });

  it('limits the current milestone to menu and availability tools', () => {
    expect(WAITER_INSTRUCTIONS).toContain('get_menu');
    expect(WAITER_INSTRUCTIONS).toContain('get_menu_item');
    expect(WAITER_INSTRUCTIONS).toContain('filter_menu');
    expect(WAITER_INSTRUCTIONS).toContain('check_availability');
    expect(WAITER_INSTRUCTIONS).not.toContain('get_cart');
    expect(WAITER_INSTRUCTIONS).not.toContain('add_to_cart');
    expect(WAITER_INSTRUCTIONS).not.toContain('create_order_draft');
    expect(WAITER_INSTRUCTIONS).not.toContain('place_order');
  });

  it('states that cart and ordering are not available yet', () => {
    expect(WAITER_INSTRUCTIONS).toMatch(/Cart and ordering are not available yet/i);
  });

  it('contains no prices, quantities, or session identifiers', () => {
    expect(WAITER_INSTRUCTIONS).not.toMatch(/\d/);
    expect(WAITER_INSTRUCTIONS.toLowerCase()).not.toContain('sessionid');
    expect(WAITER_INSTRUCTIONS).not.toContain('priceCents');
    expect(WAITER_INSTRUCTIONS).not.toContain('totalCents');
    expect(WAITER_INSTRUCTIONS).not.toContain('draftId');
    expect(WAITER_INSTRUCTIONS).not.toContain('confirmationId');
  });
});

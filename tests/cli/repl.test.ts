import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { WaiterTurnResult } from '../../src/agent/runner.js';
import { runRepl } from '../../src/cli/repl.js';
import { createCartService } from '../../src/services/cart.service.js';
import { createMenuService } from '../../src/services/menu.service.js';

function streamHarness() {
  const input = new PassThrough();
  const output = new PassThrough();
  let outputText = '';
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => { outputText += chunk; });
  return {
    input,
    output,
    readOutput: () => outputText,
    finishInput: (lines: readonly string[]) => input.end(`${lines.join('\n')}\n`),
  };
}

function success(text: string): WaiterTurnResult {
  return { ok: true, text, turnId: 'turn_test' };
}

describe('runRepl', () => {
  it('shows welcome and help, ignores empty input, and exits without calling the runner for commands', async () => {
    const streams = streamHarness();
    const runTurn = vi.fn(async () => success('unused'));
    const cartService = createCartService(createMenuService());
    streams.finishInput(['', '/help', '/not-a-command', '/exit']);

    await expect(runRepl({
      runner: { runTurn },
      cartService,
      sessionId: 'session_cli',
      input: streams.input,
      output: streams.output,
    })).resolves.toBe('exit_command');

    expect(runTurn).not.toHaveBeenCalled();
    expect(streams.readOutput()).toContain('Welcome to TableMate Bistro.');
    expect(streams.readOutput()).toContain('/help  Show this help.');
    expect(streams.readOutput()).toContain('Unknown command.');
    expect(streams.readOutput()).toContain('Goodbye.');
  });

  it('continues after turn failures and rejects oversized input without a model call', async () => {
    const streams = streamHarness();
    const runTurn = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: 'MODEL_ERROR', text: 'Please try again.', turnId: 'turn_1' } satisfies WaiterTurnResult)
      .mockResolvedValueOnce(success('The menu is available.'));
    const cartService = createCartService(createMenuService());
    streams.finishInput(['x'.repeat(2_001), 'first request', 'second request', '/exit']);

    await runRepl({
      runner: { runTurn },
      cartService,
      sessionId: 'session_cli',
      input: streams.input,
      output: streams.output,
    });

    expect(runTurn).toHaveBeenCalledTimes(2);
    expect(runTurn).toHaveBeenNthCalledWith(1, 'first request', 'session_cli');
    expect(runTurn).toHaveBeenNthCalledWith(2, 'second request', 'session_cli');
    expect(streams.readOutput()).toContain('That message is too long.');
    expect(streams.readOutput()).toContain('Please try again.');
    expect(streams.readOutput()).toContain('The menu is available.');
  });

  it('hides unexpected runner exceptions and continues the conversation', async () => {
    const streams = streamHarness();
    const runTurn = vi.fn()
      .mockRejectedValueOnce(new Error('provider key=private-secret at C:\\internal\\sdk.js'))
      .mockResolvedValueOnce(success('I can still help.'));
    const cartService = createCartService(createMenuService());
    streams.finishInput(['first request', 'second request', '/exit']);

    await runRepl({
      runner: { runTurn },
      cartService,
      sessionId: 'session_cli',
      input: streams.input,
      output: streams.output,
    });

    expect(streams.readOutput()).toContain('I could not process that request.');
    expect(streams.readOutput()).toContain('I can still help.');
    expect(streams.readOutput()).not.toContain('private-secret');
    expect(streams.readOutput()).not.toContain('sdk.js');
    expect(runTurn).toHaveBeenCalledTimes(2);
  });

  it('renders only plain text when a turn also carries presentation blocks', async () => {
    const streams = streamHarness();
    const cartService = createCartService(createMenuService());
    const runTurn = vi.fn(async () => ({
      ok: true as const,
      text: 'Here is the menu.',
      turnId: 'turn_test',
      blocks: [
        {
          type: 'food_cards' as const,
          title: 'Matching dishes',
          items: [
            {
              menuItemId: 'vegetable_samosa',
              name: 'Vegetable Samosa',
              description: 'Crisp pastry.',
              priceCents: 15_000,
              currency: 'BDT' as const,
              available: true,
              isVegetarian: true,
              isSpicy: false,
              dietaryTags: ['vegetarian' as const],
              allergens: ['gluten' as const],
            },
          ],
          truncated: false,
        },
      ],
    }));
    streams.finishInput(['Show me the menu.', '/exit']);

    await runRepl({
      runner: { runTurn },
      cartService,
      sessionId: 'session_cli',
      input: streams.input,
      output: streams.output,
    });

    const output = streams.readOutput();
    expect(output).toContain('Here is the menu.');
    expect(output).not.toContain('food_cards');
    expect(output).not.toContain('Matching dishes');
    expect(output).not.toContain('Vegetable Samosa');
  });

  it('renders the backend cart after a successful cart operation', async () => {
    const streams = streamHarness();
    const cartService = createCartService(createMenuService());
    const runTurn = vi.fn(async () => {
      cartService.addItem('session_cli', 'vegetable_samosa', 2);
      return success('I added two vegetable samosas.');
    });
    streams.finishInput(['Add two samosas.', '/exit']);

    await runRepl({
      runner: { runTurn },
      cartService,
      sessionId: 'session_cli',
      input: streams.input,
      output: streams.output,
    });

    expect(streams.readOutput()).toContain('Total: BDT 300.00');
    expect(streams.readOutput()).toContain('Vegetable Samosa x 2');
  });

  it('ends cleanly when the injected interrupt signal fires', async () => {
    const streams = streamHarness();
    const controller = new AbortController();
    const cartService = createCartService(createMenuService());
    const runTurn = vi.fn(async () => success('unused'));
    const finished = runRepl({
      runner: { runTurn },
      cartService,
      sessionId: 'session_cli',
      input: streams.input,
      output: streams.output,
      signal: controller.signal,
    });

    controller.abort();

    await expect(finished).resolves.toBe('interrupted');
    expect(runTurn).not.toHaveBeenCalled();
    expect(streams.readOutput()).toContain('Goodbye.');
  });
});

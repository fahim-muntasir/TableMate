import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import type { CartService } from '../services/cart.service.js';
import type { WaiterRunner, WaiterTurnResult } from '../agent/runner.js';
import type { Logger } from '../logging/logger.js';
import { MAX_INPUT_LENGTH } from '../agent/runner.js';
import { renderCart } from './render.js';

const WELCOME = [
  'Welcome to TableMate Bistro.',
  'You are chatting with the TableMate Restaurant Waiter.',
  'Ask about the menu, recommendations, or your cart. Type /help for commands.',
].join('\n');

const HELP = [
  'Available commands:',
  '  /help  Show this help.',
  '  /exit  End this conversation.',
  'For order confirmation, reply exactly yes/y or no/n to the application prompt.',
].join('\n');

const SAFE_TURN_ERROR = 'I could not process that request. Please try again.';

export interface ReplOptions {
  readonly runner: Pick<WaiterRunner, 'runTurn'>;
  readonly cartService: Pick<CartService, 'getCart'>;
  readonly sessionId: string;
  readonly input: Readable;
  readonly output: Writable;
  readonly signal?: AbortSignal | undefined;
  readonly logger?: Logger | undefined;
}

export type ReplExitReason = 'exit_command' | 'end_of_input' | 'interrupted';

function writeLine(output: Writable, text: string): void {
  output.write(`${text}\n`);
}

function writePrompt(output: Writable): void {
  output.write('You> ');
}

function cartsMatch(
  left: ReturnType<CartService['getCart']>,
  right: ReturnType<CartService['getCart']>,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function commandFor(line: string): 'help' | 'exit' | 'unknown' | undefined {
  if (!line.startsWith('/')) return undefined;
  const command = line.toLowerCase();
  if (command === '/help') return 'help';
  if (command === '/exit') return 'exit';
  return 'unknown';
}

/** Reads customer input and renders backend cart changes without owning business logic. */
export async function runRepl({
  runner,
  cartService,
  sessionId,
  input,
  output,
  signal,
  logger,
}: ReplOptions): Promise<ReplExitReason> {
  const readline = createInterface({ input, output, crlfDelay: Infinity });
  let exitReason: ReplExitReason = 'end_of_input';
  let interrupted = signal?.aborted ?? false;
  const handleAbort = (): void => {
    interrupted = true;
    exitReason = 'interrupted';
    readline.close();
  };

  signal?.addEventListener('abort', handleAbort, { once: true });
  if (interrupted) handleAbort();

  writeLine(output, WELCOME);
  writePrompt(output);
  try {
    for await (const line of readline) {
      if (interrupted) break;
      const message = line.trim();
      if (message.length === 0) {
        writePrompt(output);
        continue;
      }

      const command = commandFor(message);
      if (command === 'help') {
        writeLine(output, HELP);
        writePrompt(output);
        continue;
      }
      if (command === 'exit') {
        exitReason = 'exit_command';
        break;
      }
      if (command === 'unknown') {
        writeLine(output, 'Unknown command. Type /help to see available commands.');
        writePrompt(output);
        continue;
      }
      if (line.length > MAX_INPUT_LENGTH) {
        writeLine(output, 'That message is too long. Please shorten it and try again.');
        writePrompt(output);
        continue;
      }

      let cartBefore: ReturnType<CartService['getCart']> | undefined;
      try {
        cartBefore = cartService.getCart(sessionId);
      } catch (error) {
        logger?.error('cli.cart_read_error', {
          errorName: error instanceof Error ? error.name : typeof error,
        });
      }

      let result: WaiterTurnResult;
      try {
        writeLine(output, 'Thinking...');
        result = await runner.runTurn(message, sessionId);
      } catch (error) {
        logger?.error('cli.turn_error', {
          errorName: error instanceof Error ? error.name : typeof error,
        });
        writeLine(output, SAFE_TURN_ERROR);
        writePrompt(output);
        continue;
      }
      writeLine(output, result.text);

      try {
        const cartAfter = cartService.getCart(sessionId);
        if (cartBefore !== undefined && !cartsMatch(cartBefore, cartAfter)) {
          writeLine(output, renderCart(cartAfter));
        }
      } catch (error) {
        logger?.error('cli.cart_render_error', {
          errorName: error instanceof Error ? error.name : typeof error,
        });
      }
      writePrompt(output);
    }
  } finally {
    signal?.removeEventListener('abort', handleAbort);
    readline.close();
    writeLine(output, '');
    writeLine(output, 'Goodbye.');
  }

  return exitReason;
}

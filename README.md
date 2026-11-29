# TableMate

An AI-powered restaurant waiter built with TypeScript, Node.js, the Vercel AI
SDK, Google Gemini, and grammY. A customer talks to it in natural language to
explore a menu, get recommendations, manage a cart, and place an order after
explicit confirmation through either the terminal or a Telegram bot.

## Development status

**Milestones 01–13 are implemented:** the Gemini-backed TableMate waiter has
session-scoped conversation history, deterministic cart and order services,
session-bound tools, an application-owned order approval flow, an interactive
terminal experience, a Telegram long-polling adapter with per-user sessions, and
end-to-end MVP integration coverage. Payment processing is not implemented.

Implemented; automated test coverage is in place:

- strict TypeScript with ESM and separate typecheck/build configurations,
- npm scripts for development, Telegram development, build, start, typecheck,
  and tests,
- Vitest with a Node environment and deterministic AI SDK mock models,
- environment loading and validation with Zod,
- a structured JSON-lines logger with redaction,
- a terminal REPL with a generated customer session, `/help` and `/exit`,
  Ctrl+C/EOF handling, and safe model-error messages,
- domain types and Zod validation schemas for menu items, dietary and customer
  preferences, cart views, order drafts, and orders,
- a domain error taxonomy with customer-safe messages,
- a validated, frozen mock menu with 23 BDT-priced items across starters, mains,
  desserts, and drinks,
- a deterministic menu service for listing, filtering, and retrieving items by
  category, budget, spicy/vegetarian preference, excluded ingredients, text
  query, and availability,
- an in-memory `ConversationSessionStore` that isolates Vercel AI SDK message
  history by customer session, and a deterministic `CartService` that stores
  session-keyed item quantities, checks availability and stock, and derives
  prices and totals from `MenuService`,
- menu and cart agent tools built with the Vercel AI SDK `tool()` API, each
  validating input with Zod and returning the shared `{ ok, data }` or
  `{ ok, error }` envelope. Cart ownership comes from trusted application
  context; model arguments cannot contain session IDs or prices.
- a single `TableMate Restaurant Waiter` agent with menu, cart, and order
  instructions, a safe tool-loop runner configured through `GEMINI_MODEL`, and mocked
  tests for menu retrieval, recommendations, availability, allergen filtering,
  clarification, tool errors, and unregistered tools.
- immutable order snapshots with session-bound draft, validation, confirmation,
  cancellation, and cart-clear behavior; no model-callable confirmation tool.
- plain-text cart panels formatted from backend prices and totals, plus an
  application-rendered order summary with an exact confirmation prompt.
- deterministic full-MVP integration tests covering recommendations, cart
  changes, order lifecycle transitions, rejection, confirmation, duplicate
  confirmation, concurrent customer sessions, availability changes, and safe
  error handling with mocked models only.
- a grammY Telegram adapter with private-text handling, `/start`, `/help`, and
  `/reset`, per-Telegram-user session mapping, serialized turns, chunked
  replies, and safe Telegram API error handling.

The application maintains order and approval state in process memory; process
restart discards it. The terminal interface uses one conversation session per
process. The Telegram interface maps each Telegram user to an independent
session. Confirm orders with `yes` or `y`; cancel with `no` or `n`. Other input
leaves a pending confirmation open.

## Requirements

- Node.js `>=22.12.0` (verified with `v22.23.1`)
- npm (verified with `10.9.8`)

## Setup

```bash
npm install
```

Create a local environment file from the template:

```bash
# PowerShell
Copy-Item .env.example .env

# POSIX shell
cp .env.example .env
```

Then set `GOOGLE_GENERATIVE_AI_API_KEY` in `.env`. Never commit `.env`; it is
ignored by Git. The key and `GEMINI_MODEL` are validated at startup and used
when the agent makes model requests. Set `TELEGRAM_BOT_TOKEN` only when running
the Telegram interface; the terminal interface does not require it.

## Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes | none | Google Gemini API key. Never commit or log it. |
| `GEMINI_MODEL` | Yes | `gemini-3.5-flash-lite` in `.env.example` | Gemini model identifier. |
| `TELEGRAM_BOT_TOKEN` | Telegram only | none | Bot token from BotFather. Never commit or log it. |
| `LOG_LEVEL` | No | `info` | One of `debug`, `info`, `warn`, `error`. |

Missing or invalid configuration fails fast with a message that names the
variable and allowed values, but never prints the supplied values.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the terminal app (`src/index.ts`) directly with `tsx`. |
| `npm run dev:telegram` | Run the Telegram bot (`src/telegram/main.ts`) with `tsx`. |
| `npm run build` | Compile `src/` to `dist/` with `tsconfig.build.json`. |
| `npm start` | Run the built terminal app from `dist/`. Requires a build first. |
| `npm run telegram` | Run the built Telegram bot from `dist/`. Requires a build first. |
| `npm run typecheck` | Type-check `src/`, `tests/`, and `vitest.config.ts`. |
| `npm test` | Run the Vitest suite once. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run check` | Typecheck, then run the test suite. |

## Running

Development:

```bash
npm run dev
```

Build and run the compiled output:

```bash
npm run build
npm start
```

With valid configuration, the app writes structured startup logs to stderr and
opens an interactive conversation on stdout:

```text
{"timestamp":"...","level":"info","event":"app.start","fields":{...}}
Welcome to TableMate Bistro.
You are chatting with the TableMate Restaurant Waiter.
Ask about the menu, recommendations, or your cart. Type /help for commands.
You>
```

Type natural-language requests to explore the menu and manage the cart. The CLI
shows authoritative cart totals after a cart change and presents the backend
order summary before asking for confirmation. Type `/help` to see commands,
`/exit` to end the conversation, or press Ctrl+C to leave. A model or tool error
is shown safely and does not end the conversation.

With missing configuration the app exits with code `1` and prints a safe message:

```text
Invalid environment configuration:
  - GOOGLE_GENERATIVE_AI_API_KEY is required
Copy .env.example to .env and fill in the required values.
```

### Telegram bot

1. Create a bot with [BotFather](https://t.me/BotFather) and copy its token.
2. Put the token in `.env` as `TELEGRAM_BOT_TOKEN=...`. Never commit it.
3. Run long polling locally:

```bash
npm run dev:telegram
```

Open a private chat with the bot and send `/start`. Supported commands are
`/start`, `/help`, and `/reset`; `/reset` clears that user's conversation and
cart and starts a fresh session. Only private text conversations are supported.
Each Telegram user gets an independent session, and history is kept in process
memory.

The adapter is webhook-compatible: `createTelegramBot` returns a grammY `Bot`,
and a future webhook host can call `bot.handleUpdate(update)` instead of
`bot.start()`. No web framework is included in the MVP.

## Project structure

```text
src/
  config/log-level.ts Shared log level names and type
  config/env.ts       Environment loading, Zod validation, typed AppConfig
  data/menu.ts        Validated, frozen BDT mock menu
  domain/types.ts     Zod schemas and inferred domain types
  domain/errors.ts    Domain error taxonomy and safe messages
  services/menu.service.ts Deterministic menu reads and filtering
  services/cart.service.ts Deterministic session-scoped cart operations
  services/order.service.ts Order snapshots, validation, confirmation, cancellation
  services/order-approval.service.ts One-use application grants
  services/order-approval-workflow.ts yes/no/expiry bridging
  session/conversation-session-store.ts In-memory conversation histories
  agent/tools/result.ts    Tool result envelope and error mapping
  agent/tools/menu.tools.ts Menu and availability tools
  agent/tools/cart.tools.ts Cart tools
  agent/tools/order.tools.ts Order preparation tools
  agent/tools/index.ts     Tool-layer exports
  agent/instructions.ts    Waiter, cart, and order instructions
  agent/waiter-agent.ts    Single agent definition
  agent/runner.ts          Vercel AI SDK tool-loop runner and safe error mapping
  telegram/session-registry.ts Telegram user to session mapping
  telegram/message-handler.ts Commands, per-user serialization, safe errors
  telegram/bot.ts          grammY adapter, chunking, Telegram error handling
  telegram/main.ts         Telegram long-polling entry point
  cli/repl.ts              Interactive terminal conversation loop
  cli/render.ts            Backend cart panel formatting
  logging/logger.ts   JSON-lines logger with levels, context, and redaction
  composition.ts      Shared service, tool, and runner wiring
  index.ts            Terminal composition root and startup entry point
tests/
  setup.ts            Documents deterministic mock-model test policy
  unit/config/        Configuration tests
  unit/data/          Mock menu tests
  unit/domain/        Domain validation and error tests
  unit/logging/       Logger tests
  unit/services/      Service tests
  unit/session/       Conversation-session isolation tests
  unit/agent/tools/   Tool contract and envelope tests
  unit/telegram/      Telegram registry, handler, and bot adapter tests
  cli/                CLI rendering and REPL tests
  integration/agent/  Mock-model tool execution tests
  integration/cli/    Mock-model customer workflows through the REPL
  integration/telegram/ Mock-model Telegram continuity and isolation tests
```

## Documentation

- [Engineering rules](AGENTS.md)
- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Agent design](docs/AGENT_DESIGN.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)

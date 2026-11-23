# TableMate

An AI-powered restaurant waiter built with TypeScript, Node.js, and the OpenAI
Agents SDK. A customer talks to it in natural language to explore a menu, get
recommendations, manage a cart, and place an order after explicit confirmation.

## Development status

**Milestone 05 is implemented:** the TableMate Restaurant Waiter agent uses the
read-only menu tools and configurable model, with scripted behavior coverage.
The interactive terminal UI and cart/order workflow are not implemented yet.

Implemented and verified:

- strict TypeScript with ESM and separate typecheck/build configurations,
- npm scripts for development, build, start, typecheck, and tests,
- Vitest with a Node environment and tracing disabled in tests,
- environment loading and validation with Zod,
- a structured JSON-lines logger with redaction,
- a minimal entry point that validates configuration and reports readiness,
- domain types and Zod validation schemas for menu items, dietary and customer
  preferences, cart views, order drafts, and orders,
- a domain error taxonomy with customer-safe messages,
- a validated, frozen mock menu with 23 BDT-priced items across starters, mains,
  desserts, and drinks,
- a deterministic menu service for listing, filtering, and retrieving items by
  category, budget, spicy/vegetarian preference, excluded ingredients, text
  query, and availability,
- four read-only agent tools built with the OpenAI Agents SDK `tool()` API:
  `get_menu`, `get_menu_item`, `filter_menu`, and `check_availability`, each
  validating input with Zod and returning the shared `{ ok, data }` or
  `{ ok, error }` envelope.
- a single `TableMate Restaurant Waiter` agent with separate, menu-only system
  instructions, a safe runner configured through `OPENAI_MODEL`, and scripted
  tests for menu retrieval, recommendations, availability, allergen filtering,
  clarification, tool errors, and unregistered tools.

Not implemented yet: money helpers, cart and order services, order
confirmation, cart and order tools, and the interactive terminal UI. The entry
point constructs the agent and reports readiness; interactive turns are not
available until the terminal UI milestone.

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

Then set `OPENAI_API_KEY` in `.env`. Never commit `.env`; it is ignored by Git.
The key is validated at startup and used when the agent makes model requests.

## Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | Yes | none | OpenAI API key. Never commit or log it. |
| `OPENAI_MODEL` | No | SDK default | Model identifier. Empty means unset. |
| `LOG_LEVEL` | No | `info` | One of `debug`, `info`, `warn`, `error`. |
| `TRACING_ENABLED` | No | `false` | Only `true` or `false`. SDK tracing is opt-in. |

Missing or invalid configuration fails fast with a message that names the
variable and allowed values, but never prints the supplied values.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run `src/index.ts` directly with `tsx`. |
| `npm run build` | Compile `src/` to `dist/` with `tsconfig.build.json`. |
| `npm start` | Run the built app from `dist/`. Requires a build first. |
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

With valid configuration, the app writes a structured `app.start` record to
stderr and a readiness line to stdout, then exits with code `0`:

```text
{"timestamp":"...","level":"info","event":"app.start","fields":{...}}
TableMate Restaurant Waiter is ready. The interactive terminal UI is not implemented yet.
```

With missing configuration it exits with code `1` and prints a safe message:

```text
Invalid environment configuration:
  - OPENAI_API_KEY is required
Copy .env.example to .env and fill in the required values.
```

## Project structure

```text
src/
  config/log-level.ts Shared log level names and type
  config/env.ts       Environment loading, Zod validation, typed AppConfig
  data/menu.ts        Validated, frozen BDT mock menu
  domain/types.ts     Zod schemas and inferred domain types
  domain/errors.ts    Domain error taxonomy and safe messages
  services/menu.service.ts Deterministic menu reads and filtering
  agent/tools/result.ts    Tool result envelope and error mapping
  agent/tools/menu.tools.ts Menu and availability tools
  agent/tools/index.ts     Tool-layer exports
  agent/instructions.ts    Menu-only waiter instructions
  agent/waiter-agent.ts    Single agent definition
  agent/runner.ts          SDK runner and safe error mapping
  logging/logger.ts   JSON-lines logger with levels, context, and redaction
  index.ts            Composition root and startup entry point
tests/
  setup.ts            Disables SDK tracing for every test run
  unit/config/        Configuration tests
  unit/data/          Mock menu tests
  unit/domain/        Domain validation and error tests
  unit/logging/       Logger tests
  unit/services/      Service tests
  unit/agent/tools/   Tool contract and envelope tests
  integration/agent/  Scripted-model tool execution tests
```

## Documentation

- [Engineering rules](AGENTS.md)
- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Agent design](docs/AGENT_DESIGN.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)

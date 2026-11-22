# TableMate

An AI-powered restaurant waiter built with TypeScript, Node.js, and the OpenAI
Agents SDK. A customer talks to it in natural language to explore a menu, get
recommendations, manage a cart, and place an order after explicit confirmation.

## Development status

**Phase 0 (application foundation) is complete.**

Implemented and verified:

- strict TypeScript with ESM and separate typecheck/build configurations,
- npm scripts for development, build, start, typecheck, and tests,
- Vitest with a Node environment and tracing disabled in tests,
- environment loading and validation with Zod,
- a structured JSON-lines logger with redaction,
- a minimal entry point that validates configuration and reports readiness.

Not implemented yet: menu data, domain types, services, cart, drafts, order
confirmation, tools, the agent runtime, and the interactive terminal UI. The
entry point is intentionally one-shot for this phase.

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
The key is validated at startup but is not used until the agent milestone.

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
TableMate foundation ready. Configuration loaded; the interactive waiter is not implemented yet.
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
  logging/logger.ts   JSON-lines logger with levels, context, and redaction
  index.ts            Minimal entry point
tests/
  setup.ts            Disables SDK tracing for every test run
  unit/config/        Configuration tests
  unit/logging/       Logger tests
```

## Documentation

- [Engineering rules](AGENTS.md)
- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Agent design](docs/AGENT_DESIGN.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)

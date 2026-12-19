# TableMate — Implementation Plan

**Status:** Approved. Milestones 01–19 are implemented, including the Gemini
provider, order approval workflow, interactive terminal, Telegram adapter,
PostgreSQL persistence, multi-restaurant knowledge management, ingestion,
restaurant-scoped semantic retrieval, the agent knowledge tool, and the RAG
evaluation harness. Milestones 1A (documentation and ADRs), 1B (workspaces,
contracts, and the HTTP API foundation), 1C (guest identity and sessions), 1D
(conversation turn and history endpoints), and 1E (cart CRUD and order reads) are
implemented. Milestone 2A implements the first slice of Milestone 1F: the Next.js
customer web app's restaurant and menu landing page. Milestone 2B implements the
customer web text chat view over the existing conversation API. Milestone 2C
implements the customer web cart, pending-order panel, and read-only order details
view. Milestone 2D completes a security and documentation audit with baseline
transport hardening. Milestone 1G completes the customer API admission controls:
exact `Origin`/`Sec-Fetch-Site` validation for state-changing requests, per-guest
and per-peer token-bucket rate limiting, and a bounded chat-turn queue. Customer
Experience 3A adds backend-authored presentation blocks to the customer web chat
(food cards, collections, details, notices, suggested replies, and inline
cart/order summaries) while keeping the model prose-only and confirmation a
`yes`/`no` chat turn. CORS remains disabled because the browser never calls the
API cross-origin. Confirmation remains a conversation turn. Historical
tasks below describe the original plan and may be superseded by approved
milestone decisions.
**Version:** 2.5
**Date:** 2026-12-16
**Related documents:** `AGENTS.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`,
`docs/AGENT_DESIGN.md`, `docs/TECHNICAL_DECISIONS.md`,
`docs/TESTING_STRATEGY.md`

---

## 1. How to use this plan

- Tasks are small, ordered, and independently reviewable.
- Every task has explicit acceptance criteria and named tests.
- A task is complete only when `npm run typecheck` and `npm test` pass.
- Do not merge tasks. Do not start a task whose dependencies are incomplete.
- Requirement IDs (`FR-*`, `SEC-*`, `BLR-*`) refer to `docs/PRD.md`.
- If a task reveals a design conflict, stop and ask the human owner.

Estimated effort is expressed in relative size, not hours:

| Size | Meaning |
| --- | --- |
| S | One small file or a focused change |
| M | A service or module with tests |
| L | A cross-cutting module with several tests |

The whole plan is 34 tasks across 8 phases. Phases 0-4 build the
deterministic core. Phases 5–7 add the agent and terminal. Milestones 1A–1G
(sections 26–32) are the approved web-channel expansion and are not counted in
the original 34 tasks.

The provider-specific task notes in this original plan describe the initial
OpenAI implementation. The owner-approved Gemini migration amendment at the
end of this document is the current provider specification.

---

## 2. Phase overview

| Phase | Goal | Exit criterion |
| --- | --- | --- |
| 0 | Tooling and configuration | Typecheck, tests, and build run; env is validated |
| 1 | Domain and menu data | Menu can be listed and fetched with authoritative prices |
| 2 | Availability, recommendations, sessions | Deterministic filtering and session isolation work |
| 3 | Cart | Cart mutations, limits, and draft invalidation work |
| 4 | Draft, confirmation, order | Full order workflow enforced and tested without a model |
| 5 | Tools | Every tool validates input and returns the standard envelope |
| 6 | Agent and runner | Agent talks, calls tools, and handles approval interruptions |
| 7 | CLI and composition root | A customer can complete the flow in a terminal |

Dependency chain:

```text
Phase 0 -> Phase 1 -> Phase 2 -> Phase 3 -> Phase 4 -> Phase 5 -> Phase 6 -> Phase 7
```

Phase 2 session work can begin once Phase 1 types exist. Phase 5 tool tests can
be written against services before the agent exists. Do not begin Phase 6 before
Phase 5 is complete.

---

## 3. Phase 0 — Tooling and configuration

**Goal:** Make the repository buildable and testable before any business code is
written.

**Status: complete (2026-11-22).** Implemented `package.json` scripts, ESM,
`tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `tests/setup.ts`,
`src/config/env.ts`, `src/logging/logger.ts`, `src/index.ts`, `.env.example`, and
foundation tests. `npm run typecheck`, `npm test`, and `npm run build` pass.
Valid configuration starts the app with exit code `0`; missing or invalid
configuration prints a safe error and exits with code `1`.

### T0.1 — Package scripts, ESM, and Vitest

- **Size:** S
- **Files:** `package.json`, `package-lock.json`
- **Depends on:** none
- **Changes:**
  - Set `"type": "module"`.
  - Add scripts: `dev`, `build`, `start`, `typecheck`, `test`, `test:watch`,
    `check`.
  - Add `vitest` as a dev dependency. This is the only new dependency in the
    phase and is required by the project brief.
  - Keep `@openai/agents`, `zod`, `dotenv`, `tsx`, `typescript`,
    `@types/node`.
- **Acceptance:**
  - `npm run typecheck` runs and fails only on missing source files, not on
    configuration.
  - `npm test` invokes Vitest.
  - `npm ls vitest` shows an installed version.
- **Tests:** none yet; verified by running the scripts.
- **Notes:** Record the installed Vitest version in
  `docs/TECHNICAL_DECISIONS.md` if it differs from the planned major.

### T0.2 — TypeScript build and typecheck configuration

- **Size:** S
- **Files:** `tsconfig.json`, `tsconfig.build.json`
- **Depends on:** T0.1
- **Changes:**
  - `module: "nodenext"`, `moduleResolution: "nodenext"`, `target: "ES2023"`.
  - `strict: true`, `noUncheckedIndexedAccess: true`,
    `exactOptionalPropertyTypes: true`, `verbatimModuleSyntax: true`,
    `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`.
  - `rootDir: "src"`, `outDir: "dist"` in the build config only.
  - Include `src` in the build config and `src`, `tests`, `vitest.config.ts` in
    the typecheck config.
  - Set `types: ["node"]`.
- **Acceptance:**
  - `npm run typecheck` passes on an empty `src/index.ts` placeholder.
  - `npm run build` emits `dist/index.js`.
  - Strict flags are not weakened to make code pass.
- **Tests:** none; verified by commands.

### T0.3 — Vitest configuration and test setup

- **Size:** S
- **Files:** `vitest.config.ts`, `tests/setup.ts`
- **Depends on:** T0.1, T0.2
- **Changes:**
  - Configure the `node` environment, include `tests/**/*.test.ts`, and set a
    reasonable timeout.
  - In setup, disable SDK tracing
    (`OPENAI_AGENTS_DISABLE_TRACING=1` and/or `setTracingDisabled(true)`).
  - Do not load `.env` in tests.
- **Acceptance:**
  - `npm test` runs zero tests successfully.
  - A temporary smoke test that asserts `1 + 1 === 2` passes and is then
    removed.
  - No test requires `OPENAI_API_KEY`.
- **Tests:** configuration only.

### T0.4 — Environment configuration

- **Size:** S
- **Files:** `src/config/env.ts`, `.env.example`
- **Depends on:** T0.2
- **Changes:**
  - Load `.env` with `dotenv` only in the app entry path, not in tests.
  - Validate with Zod:
    - `OPENAI_API_KEY` required, non-empty, never logged.
    - `OPENAI_MODEL` optional string.
    - `LOG_LEVEL` enum `debug | info | warn | error`, default `info`.
    - `TRACING_ENABLED` boolean from `"true"`/`"false"`, default `false`.
  - Export a typed `AppConfig`.
  - Fail fast with a safe message that does not include the key.
- **Acceptance:**
  - Missing key produces a clear error naming the variable only.
  - Invalid `LOG_LEVEL` is rejected.
  - `.env.example` documents every variable with placeholders.
- **Tests:** `tests/unit/config/env.test.ts`
  - valid config parses,
  - missing key rejected,
  - invalid level rejected,
  - error text does not contain the key value.

### T0.5 — Structured logger

- **Size:** M
- **Files:** `src/logging/logger.ts`
- **Depends on:** T0.2
- **Changes:**
  - Levels and a `log(level, event, fields)` API.
  - Write one line per record to stderr.
  - Redact keys matching `api_key`, `apikey`, `authorization`, `token`,
    `secret`, `password`.
  - Support a child logger with `sessionId` and `turnId`.
  - Never write to stdout.
- **Acceptance:**
  - A log record is valid JSON with timestamp, level, event, and fields.
  - Secrets are replaced with `[REDACTED]`.
  - `LOG_LEVEL` filters records.
- **Tests:** `tests/unit/logging/logger.test.ts`
  - level filtering,
  - redaction of nested keys,
  - stdout is untouched.

**Phase 0 exit:** `npm run typecheck`, `npm test`, and `npm run build` pass with
only tooling and config in place.

---

## 4. Phase 1 — Domain and menu data

**Goal:** Establish the types, money rules, error taxonomy, and authoritative
menu.

**Status (2026-11-22):** Domain types, Zod schemas, the error taxonomy, the mock
menu, and the menu service are implemented and tested. T1.1 is partial (menu,
preferences, cart, draft, and order types; confirmation/session/result-envelope
types remain), and T1.3, T1.4, and T1.5 are complete. T1.2 and later tasks
remain.

### T1.1 — Domain types

- **Size:** M
- **Files:** `src/domain/types.ts`
- **Depends on:** T0.2
- **Changes:** Define `Currency`, `MenuCategory`, `DietaryTag`, `Allergen`,
  `PreferenceTag`, `MenuItem`, `DietaryPreferences`, `CustomerPreferences`,
  `CartLine`, `CartViewLine`, `CartView`, `OrderLine`, `OrderDraft`,
  `DraftStatus`, `Order`, and `OrderStatus` as Zod schemas with inferred
  TypeScript types. `ConfirmationGrant`, `SessionState`, and the tool result
  envelope types remain pending.
- **Acceptance:**
  - No imports from `@openai/agents`, `src/agent`, `src/cli`, `fs`, or
    `process`.
  - Types match the contracts in `docs/ARCHITECTURE.md` and
    `docs/AGENT_DESIGN.md`.
  - Schemas enforce integer BDT minor units, unique menu IDs, and consistent
    availability/dietary/spicy flags.
- **Tests:** `tests/unit/domain/types.test.ts` — schema validation for menu
  items, preferences, cart views, drafts, and orders.

### T1.2 — Money helpers

- **Size:** S
- **Files:** `src/domain/money.ts`
- **Depends on:** T1.1
- **Changes:** `lineTotalCents(unitPriceCents, quantity)`,
  `sumCents(values)`, `formatBdt(minorUnits)`, and a guard that rejects
  non-integer or negative minor units.
- **Acceptance:**
  - All arithmetic uses integers.
  - `formatBdt(1250)` returns `"BDT 12.50"`.
  - Non-integer input throws a domain error, not a silent rounding.
- **Tests:** `tests/unit/domain/money.test.ts`
  - line totals,
  - summation,
  - formatting including `0` and large values,
  - invalid input rejected.

### T1.3 — Error taxonomy

- **Size:** M
- **Files:** `src/domain/errors.ts`
- **Depends on:** T1.1
- **Changes:** `ToolErrorCode` union, `DomainError` class with `code`,
  `retryable`, `safeMessage`, and factory helpers for each code.
- **Status (2026-11-22):** Complete for the current call sites. All documented
  codes, the retryable mapping, and customer-safe default messages exist.
  `validationError` and `menuItemNotFound` are implemented; additional per-code
  factories are added when a service needs them, rather than up front.
- **Acceptance:**
  - Every code in `docs/AGENT_DESIGN.md` section 4.2 exists.
  - `DomainError` is the only error type services throw.
  - `safeMessage` never includes stack traces or paths.
- **Tests:** `tests/unit/domain/errors.test.ts`
  - code/retryable mapping,
  - safe message defaults,
  - `instanceof DomainError` behavior across the union.

### T1.4 — Mock menu data

- **Size:** M
- **Files:** `src/data/menu.ts`
- **Depends on:** T1.1
- **Changes:** At least 15 items across starters, mains, desserts, and drinks.
  Include vegetarian, vegan, gluten-free, dairy-free, nut-free, and halal
  coverage, several allergens, an out-of-stock item, and realistic BDT prices in
  minor units (poisha).
- **Acceptance:**
  - IDs are stable slugs.
  - At least one item has `stockQuantity: 0`.
  - At least one item is high-stock for quantity tests.
  - Data is immutable (frozen or `readonly`).
  - No real brand names or personal data.
- **Tests:** `tests/unit/data/menu.test.ts`
  - unique IDs,
  - non-negative integer prices,
  - valid enums,
  - at least one item per category,
  - at least one unavailable item.

### T1.5 — Menu service

- **Size:** M
- **Files:** `src/services/menu.service.ts`
- **Depends on:** T1.1, T1.3, T1.4
- **Changes:** `listMenu(filters)`, `getMenuItem(id)`, `getMenuItems(ids)`.
  Filter by category, availability, maximum price per item, spicy preference,
  vegetarian preference, excluded ingredients, and a case-insensitive query over
  name and description. Deterministic ordering. Filters are validated with a
  strict Zod schema.
- **Status (2026-11-22):** Complete. The factory accepts an injectable menu
  (default `MENU_ITEMS`) so tests can supply fixtures; production code uses the
  validated mock menu.
- **Acceptance:**
  - Unknown ID throws `MENU_ITEM_NOT_FOUND`; malformed input throws
    `VALIDATION_ERROR`.
  - Filters compose, and conflicting filters return an empty list, not an error.
  - Ordering is category, then name, then ID.
  - `limit` is applied after filtering, and a `truncated` flag is reported.
  - The source menu is never mutated or reordered.
- **Tests:** `tests/unit/services/menu.service.test.ts`
  - list all, category filter, query filter, available-only filter,
  - budget, spicy, vegetarian, and excluded-ingredient filters,
  - combined filters, empty results, unavailable items,
  - unknown and malformed IDs,
  - limit and truncation,
  - immutability and injected menus.

**Phase 1 exit:** Menu data and prices can be retrieved deterministically with
no model or SDK involvement. Achieved by T1.4 and T1.5.

---

## 5. Phase 2 — Availability, recommendations, and sessions

**Goal:** Deterministic filtering and session-scoped state.

### T2.1 — Availability service

- **Size:** S
- **Files:** `src/services/availability.service.ts`
- **Depends on:** T1.5
- **Changes:** `checkAvailability(itemId, quantity)` returning
  `available | insufficient_stock | unavailable`, plus
  `assertAvailable(itemId, quantity)` that throws `ITEM_UNAVAILABLE` or
  `INSUFFICIENT_STOCK`.
- **Acceptance:**
  - `stockQuantity: 0` is `unavailable`.
  - Quantity above stock is `insufficient_stock`.
  - Unknown ID throws `MENU_ITEM_NOT_FOUND`.
  - No stock is reserved or decremented.
- **Tests:** `tests/unit/services/availability.service.test.ts`
  - each status,
  - boundary quantity equal to stock,
  - unknown item,
  - no mutation of menu data.

### T2.2 — Recommendation service

- **Size:** L
- **Files:** `src/services/recommendation.service.ts`
- **Depends on:** T1.5, T2.1
- **Changes:** Apply required dietary tags (conjunctive), excluded allergens
  (conjunctive), preferred tags, max price per item, and category. Exclude
  unavailable items. Score by preferred-tag matches. Sort by score desc, then
  price asc, then name. Build deterministic `matchReasons`. Return an
  `allergenDisclaimer`.
- **Acceptance:**
  - Required tags and excluded allergens are enforced.
  - No matches returns an empty list, not an error.
  - Ties are broken deterministically.
  - `matchReasons` are derived from data, not prose generation.
  - No more than `limit` candidates.
- **Tests:** `tests/unit/services/recommendation.service.test.ts`
  - vegetarian filter,
  - allergen exclusion,
  - budget filter,
  - combined filters,
  - empty result,
  - deterministic ordering and reasons,
  - unavailable items excluded.

### T2.3 — Session store and context

- **Size:** M
- **Files:** `src/session/session-store.ts`, `src/session/session-context.ts`
- **Depends on:** T1.1, T1.3
- **Changes:** In-memory map of `sessionId -> SessionState`. `createSession()`,
  `getSession(id)` (throws `SESSION_NOT_FOUND`), `updateSession(id, mutator)`.
  Define `TableMateContext { sessionId, turnId }`.
- **Acceptance:**
  - Creating two sessions yields distinct state.
  - Unknown session throws `SESSION_NOT_FOUND`.
  - No cross-session references.
  - Session IDs use `sess_` + UUID, generated by the composition root. The
    prefix makes logs and test failures readable.
- **Tests:** `tests/unit/session/session-store.test.ts`
  - create and retrieve,
  - isolation between sessions,
  - unknown session,
  - mutator isolation.

**Phase 2 exit:** Recommendations and sessions are deterministic and isolated.

---

## 6. Phase 3 — Cart

**Goal:** Authoritative cart state with limits and draft invalidation.

### T3.1 — Cart read and add

- **Size:** M
- **Files:** `src/services/cart.service.ts`
- **Depends on:** T2.1, T2.3
- **Changes:** `getCart(sessionId)` returns a `CartView` with resolved prices and
  totals. `addItem(sessionId, itemId, quantity)` validates item existence and
  availability, merges quantities, enforces limits, and returns the new view.
- **Acceptance:**
  - Prices come from the menu service.
  - `lineTotalCents` and `totalCents` are computed by the service.
  - Adding an existing item merges.
  - Unavailable or insufficient stock is rejected.
  - Session isolation holds.
- **Tests:** `tests/unit/services/cart.service.add.test.ts`
  - add new item,
  - merge quantities,
  - unknown item,
  - unavailable item,
  - insufficient stock,
  - totals,
  - two-session isolation.

### T3.2 — Cart update, remove, and limits

- **Size:** M
- **Files:** `src/services/cart.service.ts`
- **Depends on:** T3.1
- **Changes:** `updateQuantity(sessionId, itemId, quantity)` and
  `removeItem(sessionId, itemId)`. Enforce 1–20 per line, 20 lines, 50 items.
  Return the new view.
- **Acceptance:**
  - Quantity 0, negative, fractional, or above 20 is rejected with
    `INVALID_QUANTITY` and no mutation.
  - Removing an absent item is `CART_ITEM_NOT_FOUND`.
  - Limit violations return `CART_LIMIT_EXCEEDED` and no mutation.
  - A failed mutation leaves the cart byte-for-byte unchanged.
- **Tests:** `tests/unit/services/cart.service.update.test.ts`
  - update success,
  - invalid quantities,
  - remove success,
  - remove missing,
  - line limit,
  - item limit,
  - no mutation on failure.

### T3.3 — Draft invalidation hook

- **Size:** S
- **Files:** `src/services/cart.service.ts`, `src/session/session-store.ts`
- **Depends on:** T3.2
- **Changes:** Every successful cart mutation marks the session's open draft
  stale by updating `SessionState.openDraftId`'s status. This is a state
  transition on session data, not an import of the draft service, so the
  dependency direction stays `cart -> session -> domain`.
- **Acceptance:**
  - Any successful add, update, or remove marks an open draft `stale`.
  - A failed mutation does not change draft status.
  - No draft is created by a cart mutation.
  - `cart.service.ts` does not import `order-draft.service.ts`.
- **Tests:** `tests/unit/services/cart.service.invalidation.test.ts`
  - invalidation on each mutation type,
  - no invalidation on failure,
  - no-op when no draft exists.

**Phase 3 exit:** The cart is authoritative, bounded, and invalidates drafts.

---

## 7. Phase 4 — Draft, confirmation, and order

**Goal:** The security-critical workflow, fully enforced without a model.

### T4.1 — Order draft service

- **Size:** L
- **Files:** `src/services/order-draft.service.ts`
- **Depends on:** T3.3
- **Changes:** `createDraft(sessionId)` validates a non-empty cart, re-checks
  availability, snapshots lines and totals, computes a cart fingerprint, assigns
  a monotonically increasing version, and marks any previous open draft stale.
  `getDraft(sessionId, draftId)` is session-scoped.
- **Acceptance:**
  - Empty cart is `CART_EMPTY`.
  - Any unavailable line rejects creation and names the item safely.
  - Snapshot is immutable after creation.
  - Version increments per session.
  - Previous open draft becomes stale.
  - Draft IDs use `draft_` + UUID.
- **Tests:** `tests/unit/services/order-draft.service.test.ts`
  - create from cart,
  - snapshot totals match cart,
  - empty cart,
  - unavailable line,
  - version increments,
  - previous draft staled,
  - cross-session lookup returns `DRAFT_NOT_FOUND`.

### T4.2 — Confirmation service

- **Size:** M
- **Files:** `src/services/confirmation.service.ts`
- **Depends on:** T4.1
- **Changes:** `grant(sessionId, draftId, draftVersion)` creates a single-use
  grant with a 10-minute TTL using an injectable clock. `consume(...)` validates
  session, draft, version, expiry, and prior use, then marks it consumed.
- **Acceptance:**
  - Grants use `conf_` + UUID.
  - A grant cannot be created for a stale, missing, or foreign draft.
  - Expiry uses the injected clock.
  - Consume is single-use.
  - Wrong session, draft, or version is rejected.
- **Tests:** `tests/unit/services/confirmation.service.test.ts`
  - grant success,
  - expiry at exactly TTL,
  - reuse rejected,
  - wrong draft/version/session rejected,
  - stale draft rejected.

### T4.3 — Order service placement

- **Size:** L
- **Files:** `src/services/order.service.ts`
- **Depends on:** T4.2
- **Changes:** `placeOrder(sessionId, draftId)` performs the synchronous
  check-and-commit described in `docs/ARCHITECTURE.md` section 8.5: load session,
  require an open draft, verify the fingerprint, re-check availability, require a
  valid grant, return an existing order for the idempotency key, then consume the
  grant, mark the draft placed, create the order, and clear the cart.
- **Acceptance:**
  - No valid grant → `CONFIRMATION_REQUIRED`, no mutation.
  - Expired → `CONFIRMATION_EXPIRED`.
  - Used → `CONFIRMATION_ALREADY_USED`.
  - Stale draft → `DRAFT_STALE`.
  - Fingerprint mismatch → `DRAFT_STALE`.
  - Unavailable item → `ITEM_UNAVAILABLE` or `INSUFFICIENT_STOCK`, draft stale.
  - Success creates exactly one order, consumes the grant, clears the cart.
  - Replay returns the same order with `alreadyPlaced: true`.
  - Order IDs use `ord_` + UUID.
- **Tests:** `tests/unit/services/order.service.test.ts`
  - happy path,
  - each rejection code,
  - cart cleared,
  - replay idempotency,
  - two sequential orders in one session,
  - no `await` between validation and commit (review assertion).

### T4.4 — Workflow integration tests

- **Size:** M
- **Files:** `tests/integration/order-workflow.test.ts`,
  `tests/integration/cart-draft-invalidation.test.ts`
- **Depends on:** T4.3
- **Changes:** Exercise services directly, without the SDK.
- **Acceptance:**
  - Full add → draft → grant → place flow produces one order.
  - Decline path (no grant) produces none.
  - Cart change after draft blocks placement.
  - Duplicate placement returns one order.
  - Two sessions do not interfere.
- **Tests:** as listed above.
- **Notes:** These are the primary evidence that the confirmation gate works
  independently of the model.

**Phase 4 exit:** The order workflow is enforced by services and proven by
tests. No model is involved.

---

## 8. Phase 5 — Tools

**Goal:** Thin, validated adapters over the services.

**Status (2026-11-23):** T5.1 and the menu/availability part of T5.2 are
implemented. Recommendation, cart, order, and registry tasks remain.

### T5.1 — Tool result helper

- **Size:** M
- **Files:** `src/agent/tools/result.ts`
- **Depends on:** T1.3
- **Status (2026-11-23):** Implemented as `toolSuccess`, `runTool`,
  `internalToolError`, and `invalidToolInputFallback`. A `defineTool` wrapper is
  deferred until tools need session context; the current tools are stateless
  reads.
- **Changes:** `ok(data)`, `fail(error)`, `mapError(err, logger, context)`, and a
  `defineTool` wrapper that resolves the session from `RunContext`, calls one
  service, and maps results.
- **Acceptance:**
  - `DomainError` maps to its code and safe message.
  - Unknown errors map to `INTERNAL_ERROR` and are logged with a correlation ID.
  - Stack traces never appear in the envelope.
  - Missing context yields `SESSION_NOT_FOUND`.
- **Tests:** `tests/unit/agent/tools/result.test.ts`
  - success envelope,
  - domain error mapping,
  - unknown error mapping,
  - redaction and no stack traces.

### T5.2 — Menu, availability, and recommendation tools

- **Size:** M
- **Files:** `src/agent/tools/menu.tools.ts`,
  `src/agent/tools/recommendation.tools.ts`
- **Depends on:** T5.1, T2.2
- **Status (2026-11-23):** Partial. `get_menu`, `get_menu_item`, `filter_menu`,
  and `check_availability` are implemented. They replace the earlier plan names
  `list_menu` and `check_item_availability`. `recommend_menu_items` and
  `recommendation.tools.ts` are deferred until the recommendation service
  exists.
- **Changes:** Implement `get_menu`, `get_menu_item`, `filter_menu`, and
  `check_availability` with the schemas in `docs/AGENT_DESIGN.md`.
  `recommend_menu_items` is deferred with the recommendation service.
- **Acceptance:**
  - Schemas are strict and bounded.
  - Each tool calls exactly one service method.
  - No business logic in `execute`.
  - Tool names and descriptions match the catalog.
- **Tests:** `tests/unit/agent/tools/menu.tools.test.ts`,
  `tests/integration/agent/menu.tools.integration.test.ts`.
  `tests/unit/agent/tools/recommendation.tools.test.ts` is future work.
  - valid input happy path,
  - unknown fields rejected,
  - bounds rejected,
  - service error mapped,
  - no session ID accepted.

### T5.3 — Cart tools

- **Size:** M
- **Files:** `src/agent/tools/cart.tools.ts`
- **Depends on:** T5.1, T3.2
- **Changes:** Implement `get_cart`, `add_to_cart`,
  `update_cart_item_quantity`, and `remove_from_cart`.
- **Acceptance:**
  - Session comes only from context.
  - Mutations return the full cart view.
  - Errors map to the documented codes.
  - No price or total input fields exist.
- **Tests:** `tests/unit/agent/tools/cart.tools.test.ts`
  - each tool happy path,
  - session from context,
  - injected `sessionId` rejected as an unknown field,
  - error mapping.

### T5.4 — Draft and order tools

- **Size:** M
- **Files:** `src/agent/tools/order.tools.ts`,
  `src/agent/tools/index.ts`
- **Depends on:** T5.1, T4.3
- **Changes:** Implement `create_order_draft` and `place_order`. Set
  `needsApproval: true` on `place_order` only. Export
  `createWaiterTools(deps)`.
- **Acceptance:**
  - `place_order` schema accepts only `draftId` with the `draft_` prefix.
  - `needsApproval: true` is set on `place_order`, and a test asserts that the
    normalized `needsApproval` callback resolves to `true` while the other tools
    resolve to `false`.
  - No tool accepts `confirmationId`, `totalCents`, or `sessionId`.
  - The registry returns exactly ten tools with stable names.
- **Tests:** `tests/unit/agent/tools/order.tools.test.ts`,
  `tests/unit/agent/tools/registry.test.ts`
  - draft happy path,
  - place happy path with a service fake that requires a grant,
  - approval callback assertion for `place_order` and non-approval for the rest,
  - registry names and count,
  - duplicate placement returns `alreadyPlaced`.

**Phase 5 exit:** Every tool is validated, thin, and independently tested.

---

## 9. Phase 6 — Agent and runner

**Goal:** A conversational agent that uses the tools and respects approval.

### T6.1 — Instructions

- **Size:** S
- **Files:** `src/agent/instructions.ts`
- **Depends on:** none
- **Changes:** Add the exact system instruction from `docs/AGENT_DESIGN.md`
  section 3.
- **Acceptance:**
  - The text contains no prices, item names, or session IDs.
  - The text is exported as a constant.
  - A test asserts key invariants are present (tool-first, no totals, no allergen
    guarantee, confirmation).
- **Tests:** `tests/unit/agent/instructions.test.ts`
  - required phrases present,
  - no digits resembling prices,
  - no `sessionId`.

### T6.2 — Agent definition

- **Size:** S
- **Files:** `src/agent/waiter-agent.ts`
- **Depends on:** T5.4, T6.1
- **Changes:** `createWaiterAgent({ tools, model? })` returns an `Agent` with
  name `TableMate Waiter`, the instructions, and the tools.
- **Acceptance:**
  - One agent only.
  - Model is optional and never hardcoded.
  - No business rules in the file.
- **Tests:** `tests/unit/agent/waiter-agent.test.ts`
  - name, instructions, tool count,
  - no model set when omitted.

### T6.3 — Runner wrapper and error mapping

- **Size:** L
- **Files:** `src/agent/runner.ts`
- **Depends on:** T6.2
- **Changes:** Wrap `run`/`Runner` with `maxTurns: 12`,
  `toolExecution.maxFunctionToolConcurrency: 1`, context and `MemorySession`
  passthrough, tracing configuration, and mapping of documented SDK errors to
  safe messages.
- **Acceptance:**
  - The CLI never sees a raw SDK error.
  - Each documented error maps to a distinct safe message.
  - The runner is usable in tests without an API key when a scripted model is
    injected.
  - `turnId` is attached to logs.
- **Tests:** `tests/unit/agent/runner.test.ts`
  - max turns mapping,
  - model behavior mapping,
  - timeout mapping,
  - unknown error mapping,
  - no stack traces in user-facing text.

### T6.4 — Approval interruption loop

- **Size:** L
- **Files:** `src/agent/runner.ts`, `src/cli/approval.ts` (interface only)
- **Depends on:** T6.3, T4.2
- **Changes:** Detect `result.interruptions`, validate the tool name and
  `draftId`, load the authoritative draft, delegate to an injected approval
  callback, create a grant on acceptance, approve or reject, and resume. Bound
  the loop.
- **Acceptance:**
  - Only `place_order` interruptions are accepted.
  - Draft data shown to the customer comes from the backend.
  - Acceptance creates a grant before approval.
  - Rejection creates no grant and no order.
  - A foreign or stale draft is rejected without leaking existence.
  - The loop cannot run forever.
- **Tests:** `tests/agent/approval-flow.test.ts`
  - approve path creates one order,
  - decline path creates none,
  - stale draft rejected,
  - foreign draft rejected,
  - repeated interruption bounded.

### T6.5 — Scripted agent behavior tests

- **Size:** L
- **Files:** `tests/agent/*.test.ts`
- **Depends on:** T6.4
- **Changes:** Implement the scenarios in `docs/AGENT_DESIGN.md` section 12
  using `ScriptedModel` and `model.assertComplete()`.
- **Acceptance:**
  - No live model call.
  - Each test asserts the tool sequence and final output.
  - Prompt injection scenario makes no unauthorized call.
  - Tracing disabled.
- **Tests:** menu, recommendation, cart, draft, decline, direct `place_order`,
  tool error, injection, max turns.
- **Notes:** If `ScriptedModel` cannot express the approval/resume path, use a
  small fake `Model`, document why in `docs/TECHNICAL_DECISIONS.md`, and keep the
  test deterministic.

**Phase 6 exit:** The agent converses, calls tools, and cannot bypass approval.

---

## 10. Phase 7 — CLI and composition root

**Goal:** A usable terminal application.
**Status:** Implemented as Milestone 11; direct order approval remains in the
application workflow from Milestone 10.

### T7.1 — Renderer

- **Size:** M
- **Files:** `src/cli/render.ts`
- **Depends on:** T3.2, T4.1, T4.3
- **Changes:** `renderCart` produces a plain-text panel from the authoritative
  cart service view. The runner renders pending order summaries from validated
  order snapshots.
- **Acceptance:**
  - Numbers come from the backend, never from arguments supplied by the agent.
  - Output is plain ASCII, no ANSI-dependent meaning.
  - Empty cart renders a short message.
- **Tests:** `tests/cli/render.test.ts` covers cart details, totals, and the
  empty-cart state.

### T7.2 — Application-owned approval

- **Status:** Implemented in Milestone 10.
- **Files:** `src/services/order-approval.service.ts`,
  `src/services/order-approval-workflow.ts`, `src/agent/runner.ts`
- **Changes:** The runner displays a backend order summary and routes the next
  direct customer response through the application state machine. Exact `yes`/
  `y` confirms, exact `no`/`n` cancels, and other input leaves confirmation
  pending. The terminal loop does not decide authorization.
- **Acceptance:**
  - Only `yes` and `y` create a grant.
  - Only `no` and `n` cancel; other input cannot authorize or cancel.
  - The prompt shows the authoritative total.
- **Tests:** `tests/unit/services/order-approval.service.test.ts` and
  `tests/integration/agent/waiter-agent.integration.test.ts`.

### T7.3 — REPL

- **Size:** M
- **Files:** `src/cli/repl.ts`
- **Depends on:** T7.2, T6.4
- **Changes:** Node readline loop, `/help`, `/exit`, empty-input skip,
  2,000-character limit, Ctrl+C and EOF handling, and post-turn rendering of
  authoritative cart panels when backend cart state changes.
- **Acceptance:**
  - Empty input does not call the model.
  - `/help` prints commands without a model call.
  - `/exit` and Ctrl+C exit cleanly.
  - A failed turn does not end the loop.
  - Long input is rejected with a short message.
- **Tests:** `tests/cli/repl.test.ts`
  - command handling,
  - empty input,
  - long input,
  - EOF,
  - failed turn survival.

### T7.4 — Composition root

- **Size:** M
- **Files:** `src/index.ts`
- **Depends on:** T7.3, T0.4, T0.5
- **Changes:** Load config, create logger, menu source, session store, services,
  tool registry, agent, runner, and REPL. Create one customer session at startup.
  Handle startup failures safely.
- **Acceptance:**
  - Only this file constructs concrete dependencies.
  - Missing config fails fast with a safe message.
  - Startup order matches `docs/ARCHITECTURE.md` section 6.1.
  - No business rules in this file.
- **Tests:** `tests/integration/startup.test.ts`
  - wiring creates one session,
  - missing key fails safely,
  - no duplicate service instances.

### T7.5 — README and final verification

- **Size:** S
- **Files:** `README.md`
- **Depends on:** T7.4
- **Changes:** Document setup, commands, environment variables, architecture
  links, and the confirmation flow. Remove the "pre-development" status once the
  MVP is implemented and verified.
- **Acceptance:**
  - A new developer can run the app from the README alone.
  - No secrets are committed.
  - Docs match behavior.
- **Tests:** none; manual run plus full suite.

**Phase 7 exit:** A customer can complete the full flow in a terminal, and every
acceptance criterion in `docs/PRD.md` section 13 is demonstrated.

---

## 11. Critical task detail: order placement

T4.3 is the highest-risk task. Implementation order inside it:

1. Define the idempotency key helper (`draftId + ':' + version`).
2. Load the session and the draft by ID, regardless of status.
3. Look up an existing order by idempotency key; return it with
   `alreadyPlaced: true` if present. This must precede the `open` check so a
   replay is idempotent, not an error.
4. Require the draft to be `open`. A `stale` draft returns `DRAFT_STALE`; a
   `placed` draft without an order is an internal inconsistency.
5. Compare the stored cart fingerprint with the current cart.
6. Re-check availability for every line.
7. Require an unconsumed, unexpired grant for the exact version.
8. Consume the grant.
9. Mark the draft `placed`.
10. Create the order and insert it into the session.
11. Clear the cart.
12. Return the order.

No `await` between steps 7 and 10. Tests must cover each failure before step 8
and assert that state is unchanged.

## 12. Critical task detail: approval loop

T6.4 must not trust the interruption payload for anything except the `draftId`.
The prompt and totals come from `OrderDraftService`. The grant is created by the
approval callback, which is CLI-owned, not model-owned. The runner must reject
an interruption for any tool other than `place_order`.

---

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Business logic leaks into tools | Untestable, bypassable rules | Review every `execute`; tools call one service only |
| Confirmation bypass | Unauthorized order | SDK approval + backend grant + security tests |
| Duplicate orders | Wrong charges/state | Idempotency key + draft status + tests |
| Stale draft placed | Wrong contents | Fingerprint + version + invalidation tests |
| Prompt injection | Unauthorized action | Backend authority; no dangerous tools |
| SDK API drift | Broken code | Verify against installed types; mark unverified items |
| `ScriptedModel` cannot express approval | Test gap | Fake `Model` fallback, documented |
| Scope creep | Delayed learning goal | Non-goals in PRD; no new dependencies without approval |
| Windows path/line-ending issues | Flaky scripts | ESM + NodeNext, LF in source, no shell-specific scripts |
| Hidden secret leakage | Security | Redaction tests, safe error tests |

---

## 14. Verification commands

Run before claiming any task complete:

```bash
npm run typecheck
npm test
```

Run before claiming a phase complete:

```bash
npm run build
```

Run the channel-specific suites when the change touches those layers:

```bash
npm run test:contracts
npm run test:web
npm run typecheck:web
npm run build:web
```

Run a focused test while developing:

```bash
npx vitest run tests/unit/services/cart.service.test.ts
```

Run the evaluation dataset check when the change touches retrieval or the
evaluation plane:

```bash
npm run eval:rag -- --dry-run
```

Report the exact commands and their outcomes.

---

## 15. Definition of done for the plan

The implementation plan is complete when:

- All 34 tasks are implemented or explicitly deferred with approval.
- `npm run typecheck`, `npm test`, and `npm run build` pass.
- Every acceptance criterion in `docs/PRD.md` section 13 is demonstrated.
- Coverage targets in `docs/TESTING_STRATEGY.md` are met.
- `docs/` reflects the implemented behavior.
- No secrets or sensitive data are present in the repository.

---

## 16. Recommended next task (historical)

**Superseded.** This section originally pointed at the Phase 1 money-helper task
before Phase 2. Every Phase 0–5 task is now implemented, so it has no remaining
work. The current recommendation is in section 35 (Recommended next milestone).

---

## 17. Owner-approved Gemini migration amendment

This amendment supersedes OpenAI SDK-specific instructions in the original task
descriptions above.

- Runtime agent: Vercel AI SDK `ToolLoopAgent` using `@ai-sdk/google`.
- Provider/model configuration: `GOOGLE_GENERATIVE_AI_API_KEY` and
  `GEMINI_MODEL`; the provider key is passed through the composition root and
  never logged. The example model is configurable, not hardcoded in source.
- Menu tools remain strict Zod adapters over deterministic services and are
  registered under stable snake-case names.
- Conversation memory was process-local `ModelMessage[]` maintained by the
  runner at the time of this amendment. Superseded by Milestone 14 (section 20):
  conversation sessions and messages are now persisted in PostgreSQL. No
  streaming, HTTP routes, cart, or order behavior is introduced.
- Agent tests use `MockLanguageModelV4` from `ai/test`; they must not require a
  real key or contact Gemini.
- Installed runtime versions: `ai@7.0.179` and `@ai-sdk/google@4.0.124`.
- Verify runtime changes with `npm run typecheck`, `npm test`, and
  `npm run build`.

---

## 18. Milestone 12 — Full MVP integration testing

**Status:** Implemented. Testing-only milestone; no production architecture or
dependencies changed.

The milestone exercises the complete customer flow with the real menu, cart,
order, approval, session, tool, and runner implementations. External model calls
are deterministic `MockLanguageModelV4` responses from `ai/test`; no test
requires a live provider or API key.

- `tests/integration/mvp/full-mvp.integration.test.ts` covers recommendations,
  spicy/budget filtering, multiple cart additions, quantity updates and
  removals, order summary, rejection, confirmation, duplicate confirmation,
  concurrent sessions, availability changes while pending, invalid sessions,
  empty-cart ordering, cross-session order access, and safe provider failure.
- `tests/integration/order-workflow.test.ts` covers the backend lifecycle and
  approval workflow independently of the model.
- `tests/integration/cart-draft-invalidation.test.ts` covers stale-draft
  rejection and atomic failed mutations.

A dedicated composition-root startup test remains deferred as documented in
`docs/TESTING_STRATEGY.md`; configuration validation is covered by unit tests
and the application is exercised manually with `npm run dev`.

---

## 19. Milestone 13 — Telegram bot adapter

**Status:** Implemented and approved by the human owner.

Goal: let customers chat with the same TableMate waiter on Telegram without
duplicating the agent, tools, services, or business rules.

Scope:

- `TELEGRAM_BOT_TOKEN` is optional in shared config and required only by the
  Telegram entry point.
- `src/composition.ts` builds the shared service/tool/runner graph for both
  interfaces; the terminal entry point keeps its existing behavior.
- `src/telegram/session-registry.ts` maps each Telegram user ID to an independent
  conversation session and implements `/reset`.
- `src/telegram/message-handler.ts` handles `/start`, `/help`, `/reset`, private
  and text checks, input length, safe runner errors, and per-user serialization.
- `src/telegram/bot.ts` is a thin grammY adapter that routes updates, splits
  replies at 4096 characters, and logs safe Telegram error fields.
- `src/telegram/main.ts` starts long polling and shuts down on SIGINT/SIGTERM.
  The returned `Bot` remains usable from a future webhook host through
  `bot.handleUpdate(update)`.
- `dev:telegram` and `telegram` scripts run the source and built bot.

Acceptance criteria:

- Private text messages reach the runner and replies are sent back.
- Two Telegram users have isolated sessions and carts; each user's history
  persists across messages.
- `/start`, `/help`, and `/reset` behave as documented.
- Non-private, non-text, empty, and over-long inputs are rejected safely.
- Telegram API and model failures do not crash the process or leak internals.
- `npm run typecheck`, `npm test`, and `npm run build` pass without a live
  Telegram token or Gemini key.

Deliberately out of scope: webhooks and a web framework, database persistence
(added later in Milestone 14), group chats, media handling, streaming, payments,
and long-term memory.

---

## 20. Milestone 14 — PostgreSQL conversation persistence

**Goal:** Persist customer conversation sessions and AI SDK message history in
PostgreSQL through Prisma without changing the agent, provider, confirmation gate,
or Telegram behavior.

**Changes:**

- Add pinned Prisma 7.10.1, `@prisma/client`, `@prisma/adapter-pg`, and `pg`
  dependencies plus the `effect` override.
- Add `prisma/schema.prisma` with `Customer`, `ConversationSession`,
  `ConversationMessage`, `SessionStatus`, and `MessageRole`.
- Add the initial migration, including a hand-written partial unique index for
  one `ACTIVE` session per customer.
- Add `prisma7.config.ts` and database scripts.
- Add `src/db/client.ts`, `src/db/errors.ts`, and repositories for customers and
  conversation sessions.
- Convert `ConversationSessionStore` to an asynchronous repository-backed store
  with `appendMessages`.
- Add `CustomerSessionService`; make the Telegram registry a thin async adapter.
- Update the runner, composition root, config, entry points, tests, and docs.
- Require `DATABASE_URL`; add `TEST_DATABASE_URL` and the `_test` database guard.

**Acceptance criteria:**

- Sessions and messages survive process restarts and are retrieved on new
  messages.
- Create, retrieve, update, append, and clear operations work and are
  session-scoped.
- Messages preserve order, roles, AI SDK content, tool calls, and tool results.
- One active session per customer is enforced under concurrency.
- Invalid, missing, ended, and expired sessions fail consistently without
  calling the model.
- Database failures map to safe errors and do not leak SQL, URLs, or credentials.
- Database tests use an isolated `_test` database and fail fast when it is
  unconfigured.
- `npm run typecheck`, `npm test`, and `npm run build` pass.

Deliberately out of scope: persisting cart, draft, approval, or order state;
history compaction; multi-device resume; RAG/vector search; and replacing the
agent or provider.

---

## 21. Milestone 15 — Restaurant knowledge management base

**Status:** Implemented and verified on 2026-12-05.

**Goal:** Add a database-backed, multi-restaurant knowledge management layer for
restaurant profiles, categories, and documents without connecting retrieval to
the customer-facing agent.

**Changes:**

- Add `Restaurant`, `RestaurantProfile`, `KnowledgeCategory`,
  `KnowledgeDocument`, and `KnowledgeDocumentStatus` to
  `prisma/schema.prisma`.
- Add the `20261205000000_add_restaurant_knowledge` migration, including the
  composite `(restaurantId, categoryId)` foreign key and indexes.
- Add `src/domain/knowledge.ts` for profile, opening-hours, category, document,
  metadata, status, and list-filter validation.
- Add `src/repositories/restaurant.repository.ts` and
  `src/repositories/knowledge.repository.ts`; every knowledge query is
  restaurant-scoped.
- Add `src/services/restaurant.service.ts` and
  `src/services/knowledge.service.ts` with create/get/update/delete/list
  operations and cross-tenant rejection.
- Extend the existing domain error taxonomy with management-plane codes.
- Add `prisma/seed-data.ts` and `prisma/seed.ts`; add `npm run db:seed` and the
  Prisma `migrations.seed` command.
- Add unit tests, PostgreSQL integration tests, and repeatable-seed tests.
- Serialize PostgreSQL test files because they share one test database.
- Update `AGENTS.md`, the PRD, architecture, agent design, testing strategy,
  technical decisions, and README.

**Acceptance criteria:**

- Two independent restaurants can be created with distinct profiles and opening
  hours.
- Categories and documents are owned by exactly one restaurant.
- Cross-restaurant get, update, delete, category assignment, and category
  filtering fail without leaking or mutating another tenant's data.
- The composite foreign key rejects cross-restaurant category assignment even if
  service validation is bypassed.
- Document CRUD, listing, category/status filtering, and pagination work.
- Seeding is repeatable, creates no duplicates, and does not delete
  operator-added documents.
- Existing agent, Telegram, CLI, menu, cart, order, and conversation tests remain
  green.
- `npm run typecheck`, `npm test`, and `npm run build` pass.

Deliberately out of scope: embeddings, chunks, vector search, semantic
retrieval, agent knowledge tools, prompt changes, restaurant-scoped menus, an
admin UI, and payment processing.

---

## 22. Milestone 16 — Knowledge document ingestion

**Status:** Implemented and verified on 2026-12-08.

**Goal:** Turn published knowledge documents into versioned chunks and Gemini
embeddings stored in PostgreSQL with pgvector, without exposing semantic
retrieval to the customer-facing agent.

**Changes:**

- Enable the pgvector extension and add `KnowledgeIngestionStatus`,
  `KnowledgeDocumentIngestion`, and `KnowledgeChunk` with a
  `vector(1536)` embedding column, composite foreign keys, indexes, and an HNSW
  cosine index in `20261208000000_add_knowledge_ingestion`.
- Add `src/domain/ingestion.ts` for ingestion statuses/results, chunking
  options, embedding constants, and safe error codes.
- Add `src/services/chunking.service.ts` for normalization and deterministic
  paragraph/sentence/hard-boundary chunking with bounded overlap.
- Add the provider-independent `EmbeddingService` contract and vector
  validation/L2 normalization in `src/services/embedding.service.ts`.
- Add the Gemini adapter in `src/embeddings/gemini-embedding.ts` with batching,
  timeout, bounded retries, and safe errors.
- Add `src/repositories/knowledge-ingestion.repository.ts` for ingestion state,
  chunk rows, snapshot refresh, versioned activation, and parameterized
  pgvector writes.
- Add `src/services/knowledge-ingestion.service.ts` for skip/reprocess
  decisions, failure preservation, stale-run takeover, and status/list
  operations.
- Add the management-plane `src/knowledge-ingest.ts` entry point and the
  `knowledge:ingest` npm script.
- Add `EMBEDDING_MODEL`, `EMBEDDING_MAX_RETRIES`, and `EMBEDDING_TIMEOUT_MS`
  configuration.
- Add chunking, embedding-adapter, ingestion-service, and PostgreSQL
  integration tests.
- Update `AGENTS.md`, architecture, agent design, testing strategy, technical
  decisions, and README.

**Acceptance criteria:**

- Published documents are normalized, chunked, embedded, validated, and stored
  as versioned chunks with 1536-dimension vectors.
- Unchanged content and configuration skip provider calls; changed content,
  changed configuration, or `--force` creates a new version.
- A failed attempt keeps the previous version active and records a safe error;
  a later run retries.
- Concurrent ingestion and stale activation are rejected without partial chunk
  writes.
- Chunk reads and writes are restaurant-scoped; composite foreign keys reject
  cross-restaurant references.
- Deleting a document cascades its ingestion row and chunks.
- Existing agent, Telegram, CLI, menu, cart, order, conversation, and knowledge
  tests remain green.
- `npm run typecheck`, `npm test`, and `npm run build` pass.

Deliberately out of scope: semantic search, query embedding, ranking, an agent
retrieval tool, prompt changes, restaurant profile ingestion, admin UI, and
payment processing.

---

## 23. Milestone 17 — Restaurant-scoped semantic retrieval

**Status:** Implemented and verified on 2026-12-08.

**Goal:** Provide a reusable, restaurant-scoped semantic search service over the
existing versioned pgvector chunks, without exposing retrieval to the agent or
any interface.

**Changes:**

- Add `src/domain/retrieval.ts` for query/option schemas, defaults, the metadata
  filter allowlist, the result shape, and safe retrieval errors.
- Add the `QueryEmbeddingService` contract and the `RETRIEVAL_QUERY` query path
  to the existing Gemini adapter, sharing validation, timeout, retry, batching,
  and normalization with document embeddings.
- Add `src/repositories/pgvector.ts` to share vector-literal serialization
  between ingestion and retrieval.
- Add `src/repositories/knowledge-retrieval.repository.ts` for active embedding
  configuration reads and a parameterized, restaurant-scoped cosine search with
  published/completed/active-version/model filters plus optional category and
  metadata containment filters.
- Add `src/services/knowledge-retrieval.service.ts` for validation order,
  restaurant/category ownership, configuration mismatch refusal, query embedding,
  score conversion, safe error mapping, and result assembly.
- Add `createKnowledgeRetrievalServices` in `src/composition.ts`. No entry point
  starts it, and no tool is registered.
- Add schema/service/embedding unit tests and a PostgreSQL retrieval integration
  suite covering ranking, thresholds, top-K, filters, visibility, versions,
  failure, isolation, configuration mismatch, and parameterized queries.
- Update architecture, agent design, testing strategy, technical decisions,
  AGENTS.md, and README.

**Acceptance criteria:**

- A trusted restaurant ID and a validated query return only active published
  chunks, ranked by cosine similarity and bounded by top-K and minimum similarity.
- Draft, archived, failed-ingestion, retired-version, and foreign chunks are
  excluded inside SQL.
- Category and metadata filters are restaurant-scoped and parameterized; a
  foreign category behaves as not found.
- Query embeddings use `RETRIEVAL_QUERY`, 1536 dimensions, and L2 normalization;
  document embeddings are never regenerated.
- A model or dimension mismatch returns a clear error before embedding.
- Provider failures and invalid vectors map to safe retrieval errors.
- Retrieval is not called by the agent, Telegram, or terminal, and no tool or
  instruction mentions it.
- Existing suites remain green; `npm run typecheck`, `npm test`, and
  `npm run build` pass.

Deliberately out of scope for Milestone 17 (the agent tool arrived in Milestone
18): a retrieval agent tool, prompt or instruction changes, query
rewriting/reranking, hybrid search, evaluation sets, restaurant-scoped menus,
admin UI, and payment processing.

---

## 24. Milestone 18 — Agent knowledge retrieval tool

**Status:** Implemented and verified on 2026-12-09.

**Goal:** Connect the existing restaurant-scoped retrieval service to the agent
through a single read-only tool, with grounding instructions and no weakening of
tenant isolation or transactional authority.

**Changes:**

- Add `src/agent/tools/knowledge.tools.ts` with
  `search_restaurant_knowledge`. The input schema accepts only a trimmed query of
  at most 1,000 characters and an optional stable `categoryKey`; tenant, price,
  total, filter, limit, threshold, and authorization fields are rejected.
- Close over a validated `RESTAURANT_ID` configuration value at tool construction.
- Add optional `categoryKey` support to retrieval, resolved with a tenant-scoped
  `findCategoryByKey`; `categoryId` and `categoryKey` are mutually exclusive.
- Add `runToolAsync` and map retrieval failures to `KNOWLEDGE_RETRIEVAL_FAILED`
  with a retryable flag, while keeping domain errors and `INTERNAL_ERROR` safe.
- Build the retrieval graph in `createAppServices` through a shared embedding
  builder and register the tool for both terminal and Telegram.
- Add a `RESTAURANT KNOWLEDGE` instruction section covering grounding, menu
  authority, empty results, allergens, untrusted text, and internal references.
- Add tool unit tests, retrieval category-key tests, mock-model agent and Telegram
  scenarios, and update the registered-tool assertion.
- Update architecture, agent design, PRD, testing strategy, technical decisions,
  AGENTS.md, and README.

**Acceptance criteria:**

- A policy, preparation, ingredient, takeaway, hours, or promotion question can
  call `search_restaurant_knowledge` and the answer uses returned passages only.
- A price, budget, or availability question uses menu tools, not knowledge
  retrieval, and transactional facts remain authoritative.
- Multiple tools can be called in one turn, and retrieved results remain in
  conversation history for follow-ups.
- The model cannot choose a restaurant, filter, limit, threshold, price, or
  authorization field.
- Empty results are explicit and do not cause invented policies.
- Malicious retrieved text cannot override system rules.
- Retrieval failures return a safe distinct error without provider text or paths.
- Telegram uses the same runner and keeps per-user conversations isolated.
- Existing suites remain green; `npm run typecheck`, `npm test`, and
  `npm run build` pass.

Deliberately out of scope: query rewriting, reranking, hybrid search, evaluation
dashboards, citation UI, freshness/date filtering, per-customer restaurant
binding, restaurant-scoped menus, admin UI, and payment processing.

---

## 25. Milestone 19 — Repeatable RAG evaluation

**Status:** Implemented and verified on 2026-12-10.

**Goal:** Measure retrieval and grounded-answer quality with a realistic,
repeatable dataset, deterministic checks, and comparable reports, without
changing production agent behavior or requiring paid calls in the default suite.

**Changes:**

- Add the isolated `evaluation/` plane. Production `src/` code does not import it,
  and it is not part of the agent, CLI, Telegram, or ingestion graphs.
- Add strict Zod contracts for datasets, questions, metrics, failures, samples,
  judge scores, configuration, and reports in `evaluation/domain.ts`.
- Add a 68-question dataset across `tablemate_bistro` and `spice_garden` covering
  restaurant information, hours, policies, food preparation,
  ingredients/allergens, dietary needs, delivery/takeaway, refunds, promotions,
  missing information, ambiguity, cross-restaurant attempts, and multi-document
  questions.
- Ground every expected fact and document key in `prisma/seed-data.ts` through
  `evaluation/dataset.ts`, using the production chunker and exact normalized
  matching. A seed change that invalidates the dataset fails a normal unit test.
- Add deterministic retrieval metrics (Precision@K, Recall@K, MRR, hit rate,
  tenant violations, invalid results, empty results, false positives, latency)
  and deterministic answer checks (completeness, correctness, faithfulness,
  groundedness, relevance, hallucination, appropriate uncertainty, unsupported
  numbers).
- Add retrieval and agent evaluators that isolate one failed question instead of
  aborting a run, and record safe error codes only.
- Add an optional advisory LLM judge that never overrides deterministic scores
  and records failures as errors.
- Add JSON and Markdown reports with dataset version/hash, configuration,
  per-tenant/scenario/topic metrics, failed cases, bounded samples, latency, and
  run-comparability guidance. Reports go to the gitignored
  `evaluation/reports/`.
- Add `npm run eval:rag -- --dry-run` for provider-free dataset validation and
  `--allow-live [--agent] [--judge]` for explicit live runs.
- Add deterministic tests under `tests/evaluation/` for dataset coverage and
  drift, metrics, answer checks, evaluators, adapters, judge summaries, reports,
  and CLI parsing. Synthetic fixtures cover conflicting, outdated, wrong-document,
  and foreign-tenant failure cases without touching the production seed.
- Update architecture, agent design, testing strategy, technical decisions,
  AGENTS.md, and README.

**Acceptance criteria:**

- The dataset has at least 50 questions, both tenants, and every required
  scenario and topic.
- Every expected fact appears in the expected seeded document; chunk-index
  expectations are within bounds.
- Retrieval and answer metrics are computed deterministically, with safe failure
  isolation and no provider text in reports.
- Cross-restaurant and unanswerable questions require an uncertain answer and
  fail when knowledge leaks or a policy is invented.
- The default suite requires no database, API key, or paid call.
- Live evaluation is opt-in and produces comparable JSON and Markdown reports.
- Production prompts, tools, services, and agent behavior are unchanged.
- `npm run typecheck`, `npm test`, `npm run build`, and
  `npm run eval:rag -- --dry-run` pass.

Deliberately out of scope: changing production prompts or agent behavior to
improve scores, evaluation dashboards, a new evaluation framework, benchmark
leaderboards, synthetic knowledge inserted into the production seed, private or
customer data, automatic threshold tuning, and payment processing.

---

## 26. Milestone 1A — Scope amendment and ADRs

**Status:** Implemented (documentation only) on 2026-12-12.

**Goal:** Approve the customer web channel and record the interface, identity,
repository-layout, and confirmation decisions before any code is written.

**Changes:**

- Amend `docs/PRD.md` with FR-15, FR-16, SEC-19–SEC-23, AC-17–AC-22, A-22–A-25,
  and the corresponding scope and future-work changes.
- Amend `AGENTS.md` to allow the approved web channel and disallow other
  frameworks.
- Amend `docs/ARCHITECTURE.md` with the HTTP interface boundary and planned
  packages.
- Add ADR-035–ADR-043 and amend ADR-001, ADR-008, ADR-013, ADR-021, and ADR-029.
- Add this milestone plan and the HTTP/web test layers in
  `docs/TESTING_STRATEGY.md`.
- Update `README.md` status only; no setup or script becomes available.

**Acceptance criteria:**

- No `src/`, `tests/`, `prisma/`, `evaluation/`, or package manifest is modified.
- No dependency is installed and no migration is added.
- The documents no longer contradict each other about web scope, guest identity,
  or the confirmation path.
- The planning documents clearly mark every web artifact as approved but not
  implemented.

Deliberately out of scope: any code, workspace, dependency, schema change, or
endpoint.

---

## 27. Milestone 1B — HTTP API foundation

**Goal:** Introduce the HTTP adapter over the existing runner and services without
changing business behavior.

**Status:** Implemented and verified on 2026-12-12. The routes added in this
milestone are read-only; runner and chat injection arrive with Milestone 1D.

**Changes:**

- Convert the root package to npm workspaces and add `packages/contracts` with the
  HTTP envelope and DTO Zod schemas (ADR-036, ADR-039).
- Add `src/http/` with a Fastify server, configuration for the listen port, a
  health route, and read-only restaurant and menu routes that call existing
  services (ADR-038).
- Extend `src/composition.ts` to expose the services and runner the HTTP adapter
  needs, without duplicating wiring.
- Add an API entry point and an `npm run dev:api` script (exact names confirmed at
  implementation time).
- Add `tests/integration/http/` with in-process request tests using injected
  services (no live provider, port binding, or per-test database connection).

**Acceptance criteria:**

- The API returns the `{ ok, data }` / `{ ok, error }` envelope and safe errors.
- Menu and restaurant reads match the terminal for the same backend state.
- The API imports no business rules and no second agent.
- `npm run typecheck`, `npm test`, and `npm run build` pass without a live
  provider.

Deliberately out of scope: guest identity, cart mutation, chat turns,
confirmation, the web app, rate limiting, and deployment.

---

## 28. Milestone 1C — Guest identity and sessions

**Status:** Implemented (2026-12-12).

**Goal:** Give each browser guest an independent session without accounts.

**Changes:**

- Add a nullable, unique web guest identifier (`webGuestId`) to the customer
  persistence model and a checked-in migration (ADR-040).
- Add a web-specific customer-session method analogous to the Telegram mapping
  (`getSessionIdForWebGuest`, plus state and reset methods); keep the store API
  session-scoped.
- Sign and verify the guest cookie (`src/http/guest-cookie.ts`) with
  `WEB_SESSION_SECRET`; reject missing, malformed, tampered, expired, or
  duplicated cookies before the model or services run.
- Add create/get/reset endpoints (`POST /api/v1/sessions`,
  `GET /api/v1/session`, `POST /api/v1/session/reset`) with strict empty bodies so
  a client cannot supply a session, customer, or restaurant ID.
- Add cookie-lifecycle, tamper, and isolation tests plus PostgreSQL persistence
  tests.

**Acceptance criteria:**

- Two browsers receive isolated sessions and carts.
- A tampered or absent cookie is rejected safely and creates no session.
- `/reset` clears the guest's conversation and cart and allocates a fresh session.
- Tenant isolation and the existing one-active-session index still hold.

Deliberately out of scope: accounts, OAuth, cross-device resume, and chat.

---

## 29. Milestone 1D — Conversation endpoints

**Status:** Conversation turn/history implemented (2026-12-12). The cart
endpoints originally grouped here were deferred and implemented in Milestone 1E.

**Goal:** Let a web guest hold the same conversation flow as the terminal.

**Changes (implemented):**

- Added `POST /api/v1/messages`, which sends one turn through the existing runner
  and returns the complete assistant text (ADR-044).
- Added `GET /api/v1/messages`, which projects conversation history for the web
  client as `user`/`assistant` text without leaking tool internals or another
  session's data.
- Added a read-only guest-to-active-session lookup so history reads never create a
  session.
- Serialize turns per guest session across requests with an in-process FIFO queue;
  different sessions stay independent.
- Added strict message/reply/history contracts and mock-model HTTP integration
  tests for validation, error mapping, continuity, history filtering, concurrency,
  and order confirmation through the existing runner approval workflow.

**Acceptance criteria (conversation):**

- Turns persist across requests for the life of the process and history is
  isolated per guest.
- Concurrent turns from one guest do not interleave; different guests are
  independent.
- Client-supplied session, price, total, tenant, or confirmation fields are
  rejected.
- History contains only user/assistant text, never tool payloads or internal IDs.
- A direct `yes`/`no` is handled by the existing runner approval workflow with no
  separate confirmation endpoint.

Deliberately out of scope: order read endpoints, confirmation endpoints, and the
web app UI.

---

## 30. Milestone 1E — Cart CRUD and order reads

**Status:** Implemented (2026-12-14). Confirmation remains a conversation turn;
no confirmation endpoint exists.

**Goal:** Expose the guest cart and order state over HTTP while keeping pricing,
availability, order creation, validation, and confirmation in the existing
services and runner workflow.

**Changes (implemented):**

- Added `GET /api/v1/cart`, `POST /api/v1/cart/items`,
  `PATCH /api/v1/cart/items/:menuItemId`, and
  `DELETE /api/v1/cart/items/:menuItemId`, all delegating to the existing
  session-keyed cart service.
- Added `GET /api/v1/orders/pending` and `GET /api/v1/orders/:orderId`, backed by
  the approval workflow's pending read and the ownership-checked order read.
- Reads resolve the active session read-only and never create a customer or
  session; cart mutations use the existing create-or-get session policy.
- Exposed only narrow structural service interfaces to the HTTP adapter. Approval
  mutations, confirmation grants, the session ID, and the cart fingerprint never
  reach the route layer.
- Added strict cart/order contracts and safe mapping for reachable cart/order
  errors: `400` for validation and invalid quantities, `404` for missing menu
  items, cart lines, and orders, and `409` for unavailable items, insufficient
  stock, and cart limits.
- Rejected unexpected bodies, path params, and query strings so client-supplied
  session, tenant, price, total, or confirmation fields cannot be silently
  accepted.
- Added contract, cart HTTP, and order-read HTTP tests, including guest
  isolation, price tampering, cart reset, foreign orders, stale drafts, and
  confirmation through `POST /api/v1/messages` with a model that must not be
  called.
- Kept order creation and validation on the existing `create_order_draft` and
  `validate_order` tools; no draft, validation, cancellation, or confirmation
  routes were added.

**Acceptance criteria:**

- Cart responses contain authoritative backend prices, availability, and totals.
- Cart CRUD enforces quantity, stock, availability, and cart limits; failures do
  not mutate the cart.
- Guest carts and orders are isolated, and a foreign order ID behaves as not
  found.
- Reads do not create state; mutations and resets follow the existing session
  policy.
- Confirmation over HTTP still creates exactly one order, repeats are rejected,
  and a cart change after a draft yields stale-draft rejection without clearing
  the changed cart.
- The existing CLI, Telegram, security, and confirmation suites pass unchanged
  plus the new HTTP tests.

Deliberately out of scope: payments, receipts, cart/order persistence, a clear
cart route, any second confirmation path, and the web app UI.

---

## 31. Milestone 1F — Customer web application

**Goal:** Deliver the Next.js customer app over the HTTP API.

**Status:** Milestone 2A implements the menu-browsing foundation in
`apps/customer-web`: a mobile-first server-rendered landing page with the
restaurant profile, opening hours, contact links, category navigation, menu items,
backend prices and availability, and loading, empty, and safe error states. It
imports DTOs only from `packages/contracts`, validates every response, and proxies
browser `/api` requests through a server-only `API_BASE_URL`.

Milestone 2B implements the text-only waiter chat in the same app: a dedicated
`/chat` route that bootstraps the guest session, loads the server-backed
transcript, sends one turn at a time through `POST /api/v1/messages`, and starts a
new chat through `POST /api/v1/session/reset` after an inline confirmation. The
browser adapter validates every response with the shared contracts, uses
same-origin `/api` paths, keeps no browser storage or session IDs, and renders
assistant text as plain text. A synchronous guard plus disabled UI prevents
duplicate submissions, and loading, empty, pending, and safe error states are
explicit and tested.

Milestone 2C implements the cart and order experience in the same app: a `/cart`
page reads the authoritative cart, sends absolute quantity `PATCH`es and `DELETE`
removals, refreshes on focus and visibility, and shows loading, empty,
no-session, and safe error states. The chat reads pending-order state from
`GET /api/v1/orders/pending` on bootstrap and after each attempted turn, captures
the public order ID, and reads the resolved order back with
`GET /api/v1/orders/:orderId` so confirmed and cancelled outcomes are
authoritative; the panel can fill `yes`/`no` but cannot send or confirm. A
read-only `/orders/[orderId]` page renders the order snapshot and status. The
browser calculates no prices or totals, stores no cart/order/session state, and
exposes no confirmation identifier. Confirmation remains a `yes`/`no` chat turn,
and CORS, rate limiting, and any separate confirmation path remain unimplemented.

**Changes:**

- Add `apps/customer-web` with menu, chat, cart, and confirmation views.
- Import DTO types only from `packages/contracts`; do not import `src/`, Prisma,
  or the agent (ADR-039).
- Render agent output as text, never as HTML; show backend totals.
- Add a web-specific test setup and component tests that do not require a live
  provider, a real browser, or a database.
- Add an import-boundary test.

**Acceptance criteria:**

- A customer completes menu → cart → draft → confirm in the browser.
- Prices and totals match the terminal for the same backend state.
- Guest isolation and reset work from the UI.
- Web tests run without secrets; the web build succeeds.

Deliberately out of scope: accounts, streaming, tenant picker, and payments.

---

## 32. Milestone 1G — Customer API security and abuse protection

**Status:** Implemented for the approved scope: S-1 (rate limiting and a bounded
chat-turn queue) and S-4 (explicit `Origin`/`Sec-Fetch-Site` validation). The
separate web test command already existed; the two-job CI layout and the manual
verification script remain outstanding and are not part of this approved change.

**Goal:** Protect the customer API from cross-site state changes and from request
floods without weakening session isolation or the order-confirmation workflow.

**Implemented (ADR-050):**

- `WEB_ORIGIN` is a required HTTP-only configuration value: one exact serialized
  origin with no credentials, path, query, or fragment.
- Every `POST`, `PUT`, `PATCH`, and `DELETE` under `/api/` is origin-checked before
  body parsing. A present `Origin` must match exactly after normalization; when it
  is absent, `Sec-Fetch-Site: cross-site` and `same-site` are rejected. A request
  with neither header is accepted because a non-browser client has no ambient
  cookie. Reads are not origin-checked.
- In-process token buckets meter chat turns, non-chat writes, guest-session
  creation, and reads, each per verified guest and per socket peer. Rejections are
  `429 RATE_LIMITED` with an integer `Retry-After`.
- Only the socket peer address is used. `trustProxy` stays disabled and
  `X-Forwarded-For`, `X-Real-IP`, and `Forwarded` are ignored, so a client cannot
  mint a new budget with a header.
- Chat turns pass through a bounded queue: 4 concurrent turns, 12 waiting turns
  globally, one running plus one waiting turn per session, and a 20-second wait
  deadline that also covers the wait for an execution slot. A full session queue
  is `429 RATE_LIMITED`; a full global queue or an expired wait is
  `503 SERVER_BUSY`; a disconnected client's queued turn is skipped without
  calling the model.
- Per-session FIFO ordering, the `yes`/`no` confirmation workflow, the CLI, and
  Telegram are unchanged.
- Mapped client errors are logged at `warn` and server errors at `error`, so a
  rate-limit storm cannot flood the error log.

**Carried over from Milestone 2D, now closed:**

- S-1: per-guest and per-peer rate limiting plus a bounded chat-turn queue.
- S-4: explicit `Origin` and `Sec-Fetch-Site` validation using `WEB_ORIGIN`.

**Acceptance criteria:**

- Rate limits, queue bounds, origin rejection, and spoofed forwarding headers are
  covered by deterministic unit and HTTP integration tests.
- `npm run typecheck`, `npm test`, `npm run test:contracts`, `npm run test:web`,
  `npm run typecheck:web`, `npm run build`, `npm run build:web`, and
  `npm run eval:rag -- --dry-run` pass.
- No secret, provider text, SQL, path, stack trace, guest identity, peer address,
  or supplied `Origin` value reaches the client or the log.

Deliberately out of scope: CORS, a trusted-proxy/per-client-IP mode, environment
knobs for limits, retention sweeps, canceling an in-flight model call, production
hosting, payments, streaming, accounts, and multi-tenant web support.

---

## 33. Milestone 2D — Security and documentation audit

**Status:** Implemented. Audit-only for product behavior; no customer-facing
feature, dependency, schema, or business-rule change.

**Goal:** Verify the security and architecture boundaries of the shipped HTTP and
web integration, correct the documentation, and apply low-risk transport
hardening without pulling Milestone 1G forward.

**Security changes (ADR-049):**

- `/api/*` responses send `Cache-Control: no-store`, `Vary: Cookie`, and
  `X-Content-Type-Options: nosniff`.
- The Fastify listener bounds how long a client may take to send a request
  (`requestTimeout` 120 s) while leaving handler duration uncapped for long chat
  turns. `connectionTimeout` is deliberately not set, because Fastify applies it
  as a socket-inactivity timer that also interrupts a slow handler.
- The Next.js app disables `X-Powered-By` and sends `nosniff`, `X-Frame-Options`,
  and `Referrer-Policy`. A strict CSP is not introduced.
- The restaurant `website` contract accepts only `http`/`https`.
- The logger redacts cookie-bearing keys.
- Regression tests cover each control.

**Documentation changes:** the eight documents were audited, corrected, and
de-duplicated without removing security, confirmation, testing, or product rules.
`README.md` now owns onboarding and the environment/script tables,
`docs/ARCHITECTURE.md` owns the canonical directory tree, and this plan owns the
milestone ledger.

**Acceptance criteria:**

- `npm run typecheck`, `npm test`, `npm run test:contracts`, `npm run test:web`,
  `npm run typecheck:web`, `npm run build`, `npm run build:web`, and
  `npm run eval:rag -- --dry-run` pass.
- Every documented path, command, and environment variable exists and matches the
  code.
- The remaining risks (rate limiting, origin checks, memory retention, guest data
  lifetime) are documented and assigned.

Deliberately out of scope: rate limiting, origin/CSRF enforcement, retention
sweeps, a strict CSP, new dependencies, and schema changes.

---

## 34. Customer Experience 3A — Rich backend-authored chat presentation

**Status:** Implemented (2026-12-16). Confirmation remains a `yes`/`no` chat
turn; no confirmation endpoint, model-callable confirmation action, or
client-side ordering path was added. See ADR-051.

**Goal:** Make the customer web chat rich and interactive by presenting
authoritative, backend-authored blocks (food cards, collections, details,
notices, suggested replies, and inline cart/order summaries) while the model
stays prose-only and Telegram/CLI stay plain text.

**Changes (implemented):**

- Extended the shared message contract additively: assistant messages keep the
  required plain `text` and may carry optional strict, bounded `blocks`; user
  messages reject blocks. Added `packages/contracts/src/presentation.ts`
  with discriminated-union schemas and bounds for `text`, `notice`,
  `food_cards`, `menu_collection`, `food_detail`, `suggested_replies`,
  `cart_summary`, and `order_summary`, site-relative image validation, at most 8
  blocks, at most 12 items per card collection, and at most 4 reply choices.
  `suggested_replies` is allowed at most once and must be final.
- Added `src/domain/presentation.ts`, `src/domain/order-projection.ts`, and
  `src/services/presentation.service.ts` to build blocks deterministically from
  validated successful tool results, approval states, and shared public cart/order
  DTOs. Model prose, model-supplied prices, malformed tool results, failed turns,
  and max-step turns never produce blocks. Knowledge search remains prose-only.
- Added the strict `offer_reply_choices` tool (`src/agent/tools/presentation.tools.ts`)
  accepting one to four short `{ label, message }` choices and changing no
  business state. Selecting a suggestion in the web UI only fills and focuses
  the composer; it never sends or confirms.
- Wired the runner (`src/agent/runner.ts`, `src/agent/presentation-trace.ts`) to
  trace completed tool results, build blocks, and persist them with assistant
  messages. Pending-order turns remove any `cart_summary` and emit one
  authoritative `order_summary` with application-owned Confirm/Cancel choices
  overriding model suggestions; approval turns emit confirmed summaries or safe
  notices and no blocks on failure. Updated waiter instructions to prose-only
  guidance.
- Added nullable `presentation` JSONB on `ConversationMessage`
  (`20261216000000_add_message_presentation`), aligned presentation persistence
  and validation in the repository/session store/history service, assistant-only
  projection, and text-only degradation for malformed or stale stored blocks.
  Extended HTTP reply/history routes and DTO mapping while keeping internal
  session, fingerprint, and confirmation identifiers out of responses.
- Updated the web app with rich presentation components
  (`components/chat/chat-presentation.tsx`, `food-card.tsx`,
  `food-detail-dialog.tsx`, `food-detail-panel.tsx`), a duplicate-guarded
  add-to-cart hook (`lib/cart/use-add-to-cart.ts`) over the existing cart API,
  inline cart/order summaries, accessible detail dialog behavior, image
  placeholder fallback, and suggested-reply composer fill/focus. All block text
  is rendered as text, never HTML; the browser keeps no storage, session ID,
  price arithmetic, or confirmation identifier.
- Added contract, presentation-service, tool, runner, HTTP, session/history,
  PostgreSQL persistence, CLI/Telegram plain-text parity, and web rendering and
  boundary tests. Updated PRD, architecture, agent design, testing strategy,
  technical decisions, README, and AGENTS.md.

**Acceptance criteria:**

- Assistant replies keep required plain text and may include only validated,
  bounded backend-authored blocks; model output cannot emit markup or block data.
- Blocks derive only from validated backend tool/service results; failed,
  malformed, max-step, and knowledge-only outcomes do not invent cards,
  summaries, or actions.
- Pending orders emit one authoritative order summary and application-owned
  Confirm/Cancel choices; choices only fill `yes`/`no` into the composer, and no
  confirmation ID/endpoint or auto-confirm path exists.
- Suggested replies are bounded to four, only fill/focus the composer, and never
  send; add-to-cart calls the backend endpoint and never mutates local totals.
- Telegram and CLI replies remain plain text and ignore blocks.
- Stored blocks persist across refresh, user-message blocks are rejected, and
  malformed stored blocks degrade to text-only history without breaking reads.
- Web presentation text is rendered as text, details are keyboard accessible,
  and import/storage/confirmation boundaries remain enforced by tests.
- `npm run typecheck`, `npm test`, `npm run test:contracts`, `npm run test:web`,
  `npm run typecheck:web`, `npm run build`, and `npm run build:web` pass.

Deliberately out of scope: model-authored HTML/JSX/Markdown or arbitrary blocks,
a Markdown parser, browser prose parsing, streaming, an image asset/upload
pipeline, a new UI framework or dependency, a separate confirmation endpoint or
token, changing cart/order/approval business rules, menu pricing changes, and
payment processing.

---

## 35. Recommended next milestone

The customer API now has origin enforcement, rate limiting, and a bounded chat
queue, and the web chat has rich backend-authored presentation. Remaining
hardening work that is not yet approved: a two-job CI layout and a scripted
manual verification run, CORS policy if a cross-origin client is ever introduced,
and a trusted-reverse-proxy mode if real per-client IP limits are needed (it
requires overwriting `X-Forwarded-For` and a reviewed `trustProxy` setting).
Independently, use live evaluation results to decide whether reranking, query
rewriting, or a freshness/date filter is justified before expanding knowledge
usage. Then consider a per-customer restaurant binding so the single process can
serve more than one tenant, a retained-asset/image pipeline if dish photos are
wanted, and a retention policy for in-memory orders and guest data. Payment
processing remains separately gated.

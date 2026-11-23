# TableMate — System Architecture

**Status:** Milestones 05–08 implemented: Gemini-backed waiter agent, menu and
cart tools, conversation sessions, and deterministic cart business logic. Order
and CLI remain future work.
**Version:** 1.8
**Date:** 2026-11-23
**Related documents:** `AGENTS.md`, `docs/PRD.md`, `docs/AGENT_DESIGN.md`,
`docs/TECHNICAL_DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md`,
`docs/TESTING_STRATEGY.md`

**Implementation status (2026-11-23):** Phase 0 is implemented and verified:
strict TypeScript/ESM configuration, npm scripts, Vitest, `src/config/env.ts`,
`src/logging/logger.ts`, and a one-shot `src/index.ts`. The Phase 1 domain model
is implemented in `src/domain/types.ts` (Zod schemas with inferred types),
`src/domain/errors.ts` (error taxonomy), and `src/data/menu.ts` (a validated,
frozen BDT mock menu). `src/services/menu.service.ts` implements deterministic
menu reads and filtering. The read-only tool layer is implemented in
`src/agent/tools/result.ts` (shared envelope and error mapping),
`src/agent/tools/menu.tools.ts` (`get_menu`, `get_menu_item`, `filter_menu`,
`check_availability`), and `src/agent/tools/index.ts` (exports). The Gemini
agent runtime is implemented in `src/agent/waiter-agent.ts` and
`src/agent/runner.ts`. `src/session/conversation-session-store.ts` manages
in-memory, session-scoped `ModelMessage[]` history. The deterministic
`src/services/cart.service.ts` keeps cart lines isolated by customer session and
resolves menu prices through `MenuService`. `src/agent/tools/cart.tools.ts`
exposes cart operations with strict model input schemas and session context
bound by the application runner. Order services and tools, the interactive CLI,
and business-state sessions remain design-only.

---

## 1. Architectural overview

TableMate is a layered terminal application with a single LLM agent and a
deterministic service core.

The architecture exists to enforce one rule:

> The LLM may understand, decide, and explain. The backend must validate,
> retrieve, calculate, authorize, and persist.

The design therefore separates:

- **Conversation orchestration** — Vercel AI SDK `ToolLoopAgent`, Gemini, and
  registered menu tools.
- **Business services** — menu, availability, recommendations, cart, drafts,
  confirmations, and orders.
- **Domain model** — types, money rules, state transitions, and errors.
- **Infrastructure** — mock menu data, in-memory session store, terminal I/O,
  and logging.
- **Composition root** — a single entry point that wires everything together.

No service imports the agent SDK. No tool contains business rules. No model
output is trusted for prices, inventory, totals, or authorization.

### 1.1 Design principles

1. **Deterministic core, probabilistic edge.** The LLM is at the edge; the
   services are deterministic.
2. **Tools are adapters, not brains.** A tool validates input, calls one service,
   and returns a stable result envelope.
3. **Session identity is application-owned.** The model never supplies a session
   ID.
4. **Confirmation is a backend gate.** SDK approval is necessary but not
   sufficient; a backend grant is also required.
5. **Snapshots beat live recalculation for confirmation.** A draft freezes what
   the customer is confirming.
6. **Fail safely and visibly.** Errors are typed, logged, and explained without
   leaking internals.
7. **Small and testable.** No framework or abstraction without a demonstrated
   need.

---

## 2. System context

```mermaid
flowchart LR
    Customer[Customer] -->|natural language| CLI[Terminal CLI]
    CLI -->|user turn| Runner[Agent Runner]
    Runner <-->|session-scoped ModelMessage[]| ConversationStore[(In-Memory Conversation Session Store)]
    Runner -->|prompt + tools| SDK[Vercel AI SDK]
    SDK <-->|Gemini API| Model[Google Gemini]
    SDK -->|tool call| Tools[Typed Function Tools]
    Tools -->|validated request| Services[Business Services]
    Services --> Domain[Domain Model]
    Services --> MenuData[(Mock Menu Data)]
    Services --> SessionStore[(In-Memory Session Store)]
    CLI -->|final confirmation| Approval[Approval Handler]
    Approval -->|grant / reject| Confirmation[Confirmation Service]
    Confirmation --> SessionStore
    CLI -->|authoritative summaries| Renderer[Deterministic Renderer]
    Renderer --> SessionStore
```

### 2.1 External dependencies

- Google Gemini through the `@ai-sdk/google` provider and Vercel AI SDK.
- Node.js terminal (`readline/promises`).
- No database, cache, queue, web server, or external restaurant system.

---

## 3. Container and module view

```mermaid
flowchart TB
    subgraph Entry
        Index[src/index.ts<br/>composition root]
        Config[src/config/env.ts]
    end

    subgraph Interface
        REPL[src/cli/repl.ts]
        Render[src/cli/render.ts]
        ApprovalUI[src/cli/approval.ts]
        Logger[src/logging/logger.ts]
    end

    subgraph AgentLayer
        AgentDef[src/agent/waiter-agent.ts]
        Instructions[src/agent/instructions.ts]
        AgentRunner[src/agent/runner.ts]
        ToolRegistry[src/agent/tools/index.ts]
        ToolResult[src/agent/tools/result.ts]
    end

    subgraph Services
        MenuSvc[menu.service]
        AvailabilitySvc[availability.service]
        RecommendationSvc[recommendation.service]
        CartSvc[cart.service]
        DraftSvc[order-draft.service]
        ConfirmationSvc[confirmation.service]
        OrderSvc[order.service]
    end

    subgraph Core
        Domain[src/domain]
        ConversationStore[src/session/conversation-session-store.ts]
        SessionStore[src/session/session-store.ts]
        SessionContext[src/session/session-context.ts]
        MenuData[src/data/menu.ts]
    end

    Index --> Config
    Index --> REPL
    Index --> AgentRunner
    Index --> Logger
    REPL --> Render
    REPL --> ApprovalUI
    AgentRunner --> AgentDef
    AgentRunner --> ConversationStore
    AgentDef --> Instructions
    AgentDef --> ToolRegistry
    ToolRegistry --> ToolResult
    ToolRegistry --> MenuSvc
    ToolRegistry --> AvailabilitySvc
    ToolRegistry --> RecommendationSvc
    ToolRegistry --> CartSvc
    ToolRegistry --> DraftSvc
    ToolRegistry --> OrderSvc
    ApprovalUI --> ConfirmationSvc
    Render --> CartSvc
    Render --> DraftSvc
    Render --> OrderSvc
    MenuSvc --> MenuData
    AvailabilitySvc --> MenuData
    RecommendationSvc --> MenuData
    RecommendationSvc --> AvailabilitySvc
    CartSvc --> MenuSvc
    CartSvc --> MenuData
    CartSvc --> AvailabilitySvc
    DraftSvc --> SessionStore
    DraftSvc --> CartSvc
    DraftSvc --> AvailabilitySvc
    ConfirmationSvc --> SessionStore
    OrderSvc --> SessionStore
    OrderSvc --> DraftSvc
    OrderSvc --> ConfirmationSvc
    OrderSvc --> AvailabilitySvc
    Services --> Domain
    SessionStore --> Domain
    SessionContext --> Domain
```

> The diagram is a responsibility map, not a strict import graph. The import
> rules in section 4 are authoritative.

---

## 4. Module responsibilities and boundaries

| Module | Responsibility | Must not do |
| --- | --- | --- |
| `src/index.ts` | Load config, construct services and the conversation store, wire the agent and CLI, start the REPL | Contain business rules or prompt logic |
| `src/config/env.ts` | Load `.env`, validate variables with Zod, return typed config | Log secrets or read business state |
| `src/domain/types.ts` | Zod schemas and inferred types for menu, preferences, cart, draft, order, and enums | Import SDK, CLI, or Node I/O |
| `src/domain/money.ts` | Integer minor-unit arithmetic and BDT formatting | Use floating point for money |
| `src/domain/errors.ts` | Error taxonomy and domain error class/factory | Depend on SDK or HTTP concepts |
| `src/data/menu.ts` | Validated, frozen mock menu for the single restaurant | Mutate at runtime |
| `src/services/menu.service.ts` | List, filter, and retrieve menu items | Call the model or format chat prose |
| `src/services/availability.service.ts` | Check stock for an item and quantity | Reserve or decrement inventory in MVP |
| `src/services/recommendation.service.ts` | Deterministic filtering, scoring, and match reasons | Generate prose or call the model |
| `src/services/cart.service.ts` | Keep session-keyed cart lines in memory; add, update, remove, view, and clear carts; resolve menu data and enforce cart limits | Accept prices, calculate order authorization, or depend on the agent/CLI |
| `src/services/order-draft.service.ts` | Snapshot the cart, validate availability, manage draft versions and staleness | Create orders |
| `src/services/confirmation.service.ts` | Issue, validate, consume, and expire grants | Show UI or trust model arguments |
| `src/services/order.service.ts` | Place an order atomically, enforce grants, idempotency, clear cart | Prompt the customer |
| `src/session/conversation-session-store.ts` | Create, retrieve, update, and clear SDK message history per conversation | Depend on Gemini, terminal I/O, or business state |
| `src/session/session-store.ts` | Map session IDs to business state; create/get sessions | Know about the SDK conversation |
| `src/session/session-context.ts` | Define the app context passed to the agent run | Store secrets |
| `src/agent/instructions.ts` | Build the system instruction text | Contain dynamic business facts |
| `src/agent/waiter-agent.ts` | Construct the single `Agent` with tools and model config | Contain business rules |
| `src/agent/runner.ts` | Run AI SDK turns with selected session history, handle provider results, enforce max steps and serial tool execution | Decide order validity or choose a session ID |
| `src/agent/tools/*` | Validate tool input, call one service, map result to the envelope | Calculate totals or mutate state directly |
| `src/cli/repl.ts` | Read input, handle `/help` and `/exit`, print agent output | Trust agent prose for prices |
| `src/cli/render.ts` | Render authoritative cart, draft, and order panels from services | Ask the model for numbers |
| `src/cli/approval.ts` | Show the final confirmation prompt, parse yes/no, create a grant, answer the AI SDK approval request | Auto-approve or infer consent |
| `src/logging/logger.ts` | Structured logs, levels, correlation IDs, redaction | Log secrets or full prompts by default |

### 4.1 Dependency rules

```text
cli -> agent -> services -> domain
cli -> services
services -> domain, data, session, zod (validation only)
agent -> domain, services, session, ai, @ai-sdk/google, zod
conversation-session-store -> ai (ModelMessage type and schema only)
domain -> zod (validation only; no app layers)
data -> domain
config -> zod, dotenv
index.ts -> all layers
```

- `services/` must not import `ai` or `@ai-sdk/google`. It may import Zod to validate
  its own parameters.
- `domain/` must not import Node `fs`, `process`, or the SDK. It may import Zod
  because the domain schemas are the source of truth for the inferred types.
- `agent/tools/` must not import `src/cli`.
- Only the composition root constructs concrete services.
- Tests may import any layer, but should prefer the narrowest layer.

### 4.2 Why this shape

- It keeps the AI SDK at the edge, so business logic can be tested
  without a model or API key.
- It makes the confirmation gate a service concern, not a prompt concern.
- It allows the CLI to render authoritative state independently of model prose.
- It leaves room for a future database or web adapter without rewriting the
  domain.

---

## 5. Domain model

The implemented model lives in `src/domain/types.ts`. Zod schemas are the single
source of truth, and TypeScript types are inferred from them. `CartLine` is the
cart item (the requested "CartItem"), and `CartView` is the authoritative cart
(the requested "Cart"). `priceCents` is BDT minor units (poisha), so `25000`
means BDT 250.00. `isAvailable`, `isVegetarian`, and `isSpicy` are convenience
flags kept consistent with `stockQuantity`, `dietaryTags`, and `preferenceTags`
by schema refinements.

```ts
type Currency = 'BDT';

type MenuCategory = 'starters' | 'mains' | 'desserts' | 'drinks';

type DietaryTag =
  | 'vegetarian'
  | 'vegan'
  | 'gluten_free'
  | 'dairy_free'
  | 'nut_free'
  | 'halal';

type Allergen =
  | 'gluten'
  | 'milk'
  | 'egg'
  | 'peanut'
  | 'tree_nut'
  | 'soy'
  | 'fish'
  | 'shellfish'
  | 'sesame';

type PreferenceTag = 'spicy' | 'sweet' | 'light' | 'rich' | 'high_protein';

interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: MenuCategory;
  priceCents: number; // BDT minor units (poisha)
  currency: Currency;
  isAvailable: boolean;
  isVegetarian: boolean;
  isSpicy: boolean;
  ingredients: string[];
  dietaryTags: DietaryTag[];
  allergens: Allergen[];
  preferenceTags: PreferenceTag[];
  stockQuantity: number; // 0 means unavailable
}

interface DietaryPreferences {
  requiredTags: DietaryTag[];
  excludedAllergens: Allergen[];
}

interface CustomerPreferences {
  dietary: DietaryPreferences;
  preferredTags: PreferenceTag[];
  maxPriceCents?: number; // BDT minor units
  category?: MenuCategory;
}

interface CartLine {
  menuItemId: string;
  quantity: number; // 1-20
}

interface CartViewLine {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  available: boolean;
}

interface CartView {
  lines: CartViewLine[];
  itemCount: number;
  subtotalCents: number;
  totalCents: number;
  currency: Currency;
}

interface OrderLine {
  menuItemId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

type DraftStatus = 'open' | 'placed' | 'stale';

interface OrderDraft {
  draftId: string;
  sessionId: string;
  version: number;
  status: DraftStatus;
  lines: OrderLine[];
  itemCount: number;
  subtotalCents: number;
  totalCents: number;
  currency: Currency;
  cartFingerprint: string;
  createdAt: string;
}

type OrderStatus = 'placed';

interface Order {
  orderId: string;
  sessionId: string;
  draftId: string;
  draftVersion: number;
  status: OrderStatus;
  lines: OrderLine[];
  itemCount: number;
  totalCents: number;
  currency: Currency;
  placedAt: string;
  idempotencyKey: string;
}
```

`ConfirmationGrant` and `SessionState` remain design-only and are not part of
the implemented domain model yet:

```ts
interface ConfirmationGrant {
  confirmationId: string;
  sessionId: string;
  draftId: string;
  draftVersion: number;
  createdAt: string;
  expiresAt: string;
  consumedAt?: string;
}

interface SessionState {
  sessionId: string;
  cart: CartLine[];
  drafts: Map<string, OrderDraft>;
  openDraftId?: string;
  confirmations: Map<string, ConfirmationGrant>;
  orders: Map<string, Order>;
  nextDraftVersion: number;
}
```

### 5.1 Money rules

- All amounts are integer BDT minor units (poisha). 100 poisha = BDT 1.
- Formatting happens in `src/domain/money.ts` and the CLI renderer.
- No tax, tip, or service charge in the MVP. `subtotalCents === totalCents`.
- A line total is `unitPriceCents * quantity`.
- A draft snapshots the price at draft time. Later menu price changes do not
  alter an existing draft; the draft must be recreated if the customer wants the
  new price.

### 5.2 Cart fingerprint

The fingerprint is a deterministic string derived from the cart's sorted
`menuItemId:quantity` pairs. It lets the order service detect that the cart
changed after the draft was created.

```text
cartFingerprint = SHA-256("itemA:2|itemB:1") // or a deterministic string join
```

A simple deterministic join is sufficient for the MVP; hashing is optional. The
important property is equality comparison, not cryptographic strength.

### 5.3 Menu service filtering

`createMenuService(menu)` returns `listMenu`, `getMenuItem`, and `getMenuItems`.
The default menu is `MENU_ITEMS`; the factory exists so tests can inject
fixtures. Every method validates its own arguments with Zod and throws a
`DomainError`, never a raw string.

| Filter | Rule |
| --- | --- |
| `availableOnly` | Defaults to `true`, matching the `get_menu` tool contract. `false` includes out-of-stock items. |
| `category` | Exact match on one of the four menu categories. |
| `maxPriceCents` | Inclusive maximum per item, in BDT minor units. |
| `spicy` | `true` keeps only spicy items; `false` keeps only non-spicy items. Omitted means no filter. |
| `vegetarian` | `true` keeps only vegetarian items; `false` keeps only non-vegetarian items. Omitted means no filter. |
| `excludedIngredients` | Case-insensitive substring match against the item's ingredient list. `milk` also excludes `milk powder`. |
| `query` | Case-insensitive substring match over name and description. |
| `limit` | Applied after filtering. `truncated` reports whether more items matched. |

Results are ordered by category (`starters`, `mains`, `desserts`, `drinks`), then
by name using code-unit comparison, then by ID. Code-unit comparison is used
instead of locale collation so ordering is identical on every machine. The
service never sorts or mutates the source array, and returns the authoritative
item objects by reference. `getMenuItem` and `getMenuItems` throw
`MENU_ITEM_NOT_FOUND` for unknown IDs; malformed IDs and filter objects throw
`VALIDATION_ERROR`. An empty match is a successful empty list, not an error.

---

## 6. Agent execution lifecycle

### 6.1 Startup

1. Load and validate environment variables.
2. Create the logger.
3. Create the menu data source.
4. Create the session store and one business session.
5. Create services with the store, menu data, and an injectable clock.
6. Create the tool registry bound to the services.
7. Create the single `ToolLoopAgent` with instructions, tools, and configured
   Gemini model.
8. Create the `ConversationSessionStore` and `WaiterRunner`, which use
   session-scoped model-message history.
9. Start the terminal REPL.

### 6.2 One user turn

```mermaid
sequenceDiagram
    participant U as Customer
    participant CLI
    participant R as AgentRunner
    participant SDK as Vercel AI SDK
    participant M as Google Gemini
    participant T as Tool
    participant S as Service

    U->>CLI: natural-language input
    CLI->>R: runTurn(input)
    R->>SDK: agent.generate({ messages })
    SDK->>M: prompt + tool definitions
    M-->>SDK: tool call(s)
    SDK->>T: execute(validated args, tool execution options)
    T->>S: business operation
    S-->>T: result or domain error
    T-->>SDK: tool result envelope
    SDK->>M: tool result(s)
    M-->>SDK: final text or another tool call
    SDK-->>R: generated text and response messages
    R-->>CLI: final text or safe error
    CLI-->>U: response + authoritative panels
```

The AI SDK loop is bounded by 12 model steps. The runner sets
`toolCallConcurrency: 1` so tool calls execute serially. This is a deliberate
determinism choice, not a performance optimization.

### 6.3 Tool execution

For each tool call:

1. The SDK validates the model's JSON arguments against the tool's Zod schema.
2. The tool's `execute` receives parsed input and AI SDK tool execution options.
3. Any future session-aware tool must resolve session identity from
   application-controlled context; it never accepts a session ID from input.
4. The tool calls exactly one service method.
5. The tool maps success or a domain error into the standard envelope.
6. The SDK sends the envelope back to the model.

Unexpected exceptions are caught at the tool boundary, logged with a correlation
ID, and returned as `INTERNAL_ERROR` without a stack trace.

### 6.4 Approval

Only read-only menu tools are currently registered, so the application has no
approval flow yet. When order tools are implemented, the runner must use the
Vercel AI SDK user-approval mechanism and verify its request/response loop
against the installed SDK. The application must load the authoritative draft,
ask the customer, and create the backend grant only on `yes`/`y`. The backend
grant remains an independent requirement for order placement.

### 6.5 Conversation memory

`ConversationSessionStore` stores each conversation's messages in process
memory. Business state is stored separately in `SessionStore`. They are
intentionally separate:

- Conversation memory answers "what was said?"
- Business state answers "what is in the cart, which draft is open, what was
  ordered?"

Neither is persisted to disk in the MVP. Restarting the process clears both.

### 6.6 Error handling in the runner

The runner catches documented SDK errors and maps them to safe user messages:

| Error | Handling |
| --- | --- |
| `MaxTurnsExceededError` | Apologize, suggest a shorter request, do not claim success |
| `ModelBehaviorError` | Apologize, ask the customer to rephrase |
| `ModelRefusalError` | Explain that the request cannot be completed |
| `ModelTimeoutError` | Explain the timeout, suggest retry |
| `ToolTimeoutError` | Explain which operation timed out, suggest retry |
| `ToolCallError` | Log details, return a safe tool failure message |
| `UserError` | Log configuration/usage detail, show a safe message |
| Unknown error | Log with correlation ID, show `INTERNAL_ERROR` |

The CLI stays alive after a failed turn.

---

## 7. Tool interaction contract

All tools share one envelope:

```ts
type ToolErrorCode =
  | 'VALIDATION_ERROR'
  | 'MENU_ITEM_NOT_FOUND'
  | 'ITEM_UNAVAILABLE'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_QUANTITY'
  | 'CART_EMPTY'
  | 'CART_ITEM_NOT_FOUND'
  | 'CART_LIMIT_EXCEEDED'
  | 'DRAFT_NOT_FOUND'
  | 'DRAFT_STALE'
  | 'CONFIRMATION_REQUIRED'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_ALREADY_USED'
  | 'ORDER_ALREADY_PLACED'
  | 'SESSION_NOT_FOUND'
  | 'UNAUTHORIZED_SESSION_ACCESS'
  | 'INTERNAL_ERROR';

type ToolResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: ToolErrorCode;
        message: string;
        retryable: boolean;
      };
    };
```

### 7.1 Contract rules

- Tool names are stable and snake_case.
- Tool descriptions state *what* the tool does and *when* to use it.
- Inputs use strict Zod object schemas with bounded strings, numbers, and arrays.
- Outputs are compact JSON-serializable objects. Do not return raw SDK items.
- The model must check `ok` before treating an operation as successful.
- Error messages are customer-safe and actionable.
- Tools do not expose session IDs, internal state maps, or stack traces.
- Tools do not return prices or totals that the service did not compute.
- `place_order` is the only tool that requires approval.

### 7.2 Implemented menu tools

The four read-only tools are thin adapters over `MenuService`:

| Tool | Service call | Notes |
| --- | --- | --- |
| `get_menu` | `listMenu({ category? })` | Available items only; deterministic order |
| `get_menu_item` | `getMenuItem(id)` | Full details, including an out-of-stock item |
| `filter_menu` | `listMenu({ availableOnly: true, maxPriceCents?, spicy?, vegetarian?, excludedIngredients? })` | Backend filters; echoes parsed filters |
| `check_availability` | `getMenuItem(id)` | Returns `available`, `stockQuantity`, and price |

Input validation runs twice: the SDK's strict schema rejects malformed
arguments before `execute`, and the service validates the values it receives.
Domain errors are mapped to the shared envelope. Unexpected errors are logged by
name only and returned as `INTERNAL_ERROR`; no stack trace or path reaches the
model.

The full tool catalog and per-tool schemas are in `docs/AGENT_DESIGN.md`.

---

## 8. State management

### 8.1 State categories

| State | Owner | Lifetime | Persistence |
| --- | --- | --- | --- |
| Conversation history | `ConversationSessionStore` (`ModelMessage[]`) | Conversation session | In-memory only |
| Business session | `SessionStore` | Process | None |
| Cart | `CartService` session-keyed in-memory map | Customer session | None |
| Drafts | `SessionState.drafts` | Session | None |
| Confirmation grants | `SessionState.confirmations` | Session + TTL | None |
| Orders | `SessionState.orders` | Session | None |
| Logs | Logger | Process/stream | stderr only |
| Traces | SDK tracing | Process | Opt-in, external |

### 8.2 Session isolation

- `ConversationSessionStore.createSession()` generates a `session_`-prefixed
  `crypto.randomUUID()` for each customer conversation.
- `WaiterRunner.runTurn(input, sessionId)` requires that ID. The runner retrieves
  only that session's message history before calling the agent.
- The model never chooses a session ID. It is an application argument and is
  never included in a tool schema or prompt.
- Malformed or missing IDs produce `INVALID_SESSION`; well-formed unknown or
  cleared IDs produce `SESSION_NOT_FOUND` without calling Gemini.
- `clearSession(sessionId)` removes the session and its history. Clearing an
  unknown but valid ID returns `false`; malformed IDs are rejected.
- Session records and message arrays are validated and copied at store
  boundaries so callers cannot mutate stored history by retaining a reference.
- Every service method takes a `sessionId` argument, supplied by the tool from
  application-owned context.
- Draft and order lookups are scoped to the session. A draft ID from another
  session must behave as `DRAFT_NOT_FOUND`, not leak its existence.
- Tests create multiple conversation sessions and verify prompt-history
  isolation. Business-state session isolation remains covered by service tests
  when those services are implemented.

### 8.3 Conversation-history lifecycle

The `ConversationSessionStore` is an in-memory repository independent of Gemini
and terminal I/O. It stores the Vercel AI SDK's `ModelMessage[]` format and uses
the installed SDK's `modelMessageSchema` to validate updates and return copied
records. Its operations are `createSession`, `getSession`, `updateSession`, and
`clearSession`.

For each turn, the runner reads the requested session, passes its stored
messages plus the new user message to `ToolLoopAgent.generate({ messages })`,
then saves the user message and generated `responseMessages` after a successful
completion. A failed or empty model response is not committed. Tool calls and
their results are retained as part of the SDK response messages, so later turns
can continue the conversation correctly. Histories from separate session IDs
are never combined.

The store interface is the persistence boundary for a future database or Redis
adapter. The MVP does not persist sessions: clearing a session deletes it, and
restarting the process loses every session and its history. Conversation history
is separate from business state such as a cart or order.

### 8.5 Cart state

- `CartService` stores only `menuItemId` and `quantity` in a map keyed by the
  application-supplied customer session ID. It has no dependency on terminal
  I/O, Gemini, or agent tools.
- `getCart` resolves item names, current menu prices, and availability through
  `MenuService`. The service accepts no price argument. It calculates line
  totals, subtotal, and total using integer BDT minor units (poisha); total
  equals subtotal in this MVP.
- The cart is validated on every mutation:
  - item exists,
  - item is available,
  - quantity is an integer in `[1, 20]`,
  - line count does not exceed 20,
  - total item count does not exceed 50.
- Adding an existing item merges quantities and checks the combined quantity
  against stock and cart limits before committing. Failed operations leave the
  cart unchanged.
- `removeItem`, `updateQuantity`, `clearCart`, `calculateSubtotal`, and
  `calculateTotal` are synchronous service operations. These operations are
  available through the four cart tools. Those tools resolve the session from
  validated AI SDK tool context created by the application, never model input.
- When draft management is implemented, successful cart mutations must mark the
  open draft stale. Order placement will clear the cart after its confirmation
  gate succeeds.

### 8.6 Draft state

- A draft is created from the current cart and is immutable.
- It snapshots line names, unit prices, quantities, line totals, item count,
  subtotal, total, currency, and the cart fingerprint.
- It records a monotonically increasing version per session.
- Creating a new draft marks the previous open draft stale.
- A cart mutation marks the open draft stale.
- Only an `open` draft can be placed.

### 8.7 Confirmation and order state

- A grant is created only by the CLI approval handler after an accepted
  affirmative.
- A grant is valid only for its exact `(sessionId, draftId, draftVersion)`.
- A grant expires after 10 minutes.
- `orderService.placeOrder` performs a synchronous check-and-commit:
  1. Load the session.
  2. Find the draft by ID, regardless of status.
  3. If an order already exists for the idempotency key
     (`draftId + ':' + version`), return it with `alreadyPlaced: true`. This must
     happen before the `open` check so a replay of a placed draft is
     idempotent rather than an error.
  4. Require `status === 'open'`. A `placed` draft with no order is an internal
     inconsistency; a `stale` draft returns `DRAFT_STALE`.
  5. Require the cart fingerprint to match.
  6. Re-check availability for every line.
  7. Find an unconsumed, unexpired grant for the exact draft version.
  8. Mark the grant consumed.
  9. Mark the draft placed.
  10. Create the order.
  11. Clear the cart.
- No `await` occurs between steps 7 and 10 in the MVP, so the operation is
  atomic in Node's event loop. A future async store must use a transaction or
  lock.
- The grant requirement applies to creating a new order. An idempotent replay
  for an order that already exists returns that order without requiring a fresh
  grant. This is safe because the replay cannot create a second order.

### 8.8 State transitions

```mermaid
stateDiagram-v2
    [*] --> EmptyCart
    EmptyCart --> Cart: add item
    Cart --> Cart: add/update/remove
    Cart --> DraftOpen: create draft
    DraftOpen --> DraftStale: cart change
    DraftOpen --> DraftStale: newer draft
    DraftOpen --> Placed: place with valid grant
    DraftStale --> DraftOpen: create new draft
    Placed --> EmptyCart: cart cleared
    EmptyCart --> [*]
```

The draft object itself is terminal once `placed` or `stale`; a new draft is a
new object.

---

## 9. Order confirmation flow

This is the most important flow in the product. It has two independent gates:

1. **AI SDK approval gate** — the `place_order` tool requires explicit user
   approval through the Vercel AI SDK; its request/response cycle must be
   verified when order tools are implemented.
2. **Backend confirmation gate** — `orderService.placeOrder` requires a valid,
   unconsumed grant created by the CLI after the customer typed `yes`.

```mermaid
sequenceDiagram
    autonumber
    participant U as Customer
    participant CLI
    participant R as AgentRunner
    participant A as Agent
    participant T as place_order Tool
    participant C as ConfirmationService
    participant O as OrderService
    participant S as SessionStore

    U->>CLI: "I'm ready to order"
    CLI->>R: runTurn(input)
    R->>A: generate
    A->>T: create_order_draft()
    T->>O: createDraft(sessionId)
    O->>S: load session + cart
    O->>O: validate availability, snapshot, totals
    O-->>T: draft
    T-->>A: { ok: true, draft }
    A-->>CLI: "Here is your draft... shall I place it?"
    CLI-->>U: agent text + authoritative draft panel
    U->>CLI: "yes"
    CLI->>R: runTurn("yes")
    R->>A: generate
    A->>T: place_order(draftId)
    Note over T: AI SDK pauses for application approval
    R-->>CLI: approval request with proposed draftId
    CLI->>O: load draft for current session
    O-->>CLI: authoritative draft
    CLI-->>U: final prompt with backend totals
    U->>CLI: "yes"
    CLI->>C: grant(sessionId, draftId, draftVersion)
    C-->>CLI: confirmationId
    CLI->>R: answer approval request + resume
    R->>T: execute(draftId)
    T->>O: placeOrder(sessionId, draftId)
    O->>C: consume grant
    C-->>O: valid grant
    O->>O: revalidate fingerprint + availability
    O->>S: mark draft placed, create order, clear cart
    O-->>T: order
    T-->>A: { ok: true, order }
    A-->>CLI: confirmation text
    CLI-->>U: order ID + authoritative total
```

### 9.1 Decline path

If the customer types anything other than `yes`/`y` at the final prompt:

1. The CLI does not create a grant.
2. The CLI returns a denial through the verified AI SDK approval flow.
3. The model receives the denial result and the run continues safely.
4. The agent tells the customer the order was not placed.
5. No order exists.

### 9.2 Failure between grant and execution

If the process crashes after the grant is created but before the order is
created, the grant remains unconsumed until it expires. The customer can retry
confirmation. This is acceptable for the MVP because state is in memory and a
crash loses everything anyway.

If the tool executes but the process crashes before the result is shown, the
order exists in memory only until the process exits. On restart, all state is
lost. The MVP does not claim durability.

### 9.3 Why not rely on instructions alone?

Instructions can be ignored, overridden by prompt injection, or misunderstood.
The SDK approval and backend grant are code paths. A model that is fully
compromised still cannot create an order without the application's approval and
a valid grant.

---

## 10. Error handling architecture

### 10.1 Error layers

| Layer | Responsibility |
| --- | --- |
| Zod / SDK | Reject malformed tool arguments before execution |
| Domain | Define typed errors and invariants |
| Service | Validate state transitions and throw domain errors |
| Tool | Catch domain errors, map to envelope, log unexpected errors |
| Runner | Catch SDK/model errors, keep the CLI alive |
| CLI | Show safe messages and authoritative state |

### 10.2 Domain error shape

```ts
class DomainError extends Error {
  readonly code: ToolErrorCode;
  readonly retryable: boolean;
  readonly safeMessage: string;
}
```

The `message` may contain developer detail for logs; `safeMessage` is what the
tool envelope exposes. Do not put secrets or stack traces in either.

### 10.3 Error mapping rules

- Known domain error -> `{ ok: false, error: { code, message: safeMessage, retryable } }`.
- Zod validation failure -> `VALIDATION_ERROR`, `retryable: false`.
- Unknown exception -> log with correlation ID; return `INTERNAL_ERROR`,
  `retryable: true`.
- Model/tool timeout -> safe timeout message; `retryable: true`.
- Never expose raw provider errors or stack traces.

### 10.4 Recovery guidance

The agent should:

- restate the problem in plain language,
- suggest a concrete next step (remove an item, choose another, create a new
  draft, retry),
- avoid repeating the same failing call without a change,
- never claim success after a failure.

---

## 11. Logging and observability

### 11.1 Logging

A small custom logger is sufficient. Do not add a logging framework in the MVP.

- Output: stderr, one structured record per line (JSON or key=value).
- Levels: `debug`, `info`, `warn`, `error`.
- Default level: `info`.
- Chat output: stdout only.
- Correlation: a `turnId` per user input and a `sessionId` per session.
- Events: `turn.start`, `turn.end`, `tool.start`, `tool.end`,
  `approval.requested`, `approval.granted`, `approval.rejected`, `order.placed`,
  `error`.
- Fields: timestamp, level, event, turnId, sessionId, toolName, durationMs, ok,
  errorCode.
- Redaction: keys matching `api_key`, `apikey`, `authorization`, `token`,
  `secret`, `password` are replaced with `[REDACTED]`.
- Do not log full customer messages or full prompts at `info`.
- `debug` may log truncated tool inputs/outputs only when explicitly enabled;
  document the privacy trade-off.

### 11.2 Tracing

- Provider tracing is not configured by the application.
- When enabled, use a workflow name such as `tablemate` and avoid exporting
  sensitive tool inputs/outputs.
- Tests always disable tracing.
- Tracing is a development aid, not a source of business truth.

### 11.3 Token usage

`result.state.usage` can be logged at `debug` for cost awareness. It is not a
business metric and must not affect order logic.

---

## 12. Security boundaries

```mermaid
flowchart LR
    UserText[Untrusted user text] --> Model
    Model -->|tool call arguments| Validation[Zod validation]
    Validation -->|validated args| Tool
    Tool -->|application-controlled sessionId| Service
    Service -->|authoritative data| Tool
    Tool -->|safe envelope| Model
    Model -->|prose| CLI
    CLI -->|authoritative panels| User
    Approval[CLI approval] -->|grant| Confirmation
    Confirmation -->|single-use grant| OrderService
```

Boundaries:

1. **User text -> model**: untrusted; may contain injection attempts.
2. **Model -> tool arguments**: untrusted; validated by Zod and bounded.
3. **Tool -> service**: trusted call, but service revalidates all business rules.
4. **Service -> state**: authoritative; only services mutate state.
5. **Model -> customer prose**: untrusted for numbers; CLI renders authoritative
   panels.
6. **CLI -> confirmation service**: trusted application path; the only grant
   issuer.
7. **Confirmation -> order service**: grant is single-use and bound to the exact
   draft.

### 12.1 Threat model summary

| Threat | Control |
| --- | --- |
| Prompt injection | Backend authority, no dangerous tools, session from context |
| Price tampering | No price fields in tool inputs; backend prices |
| Inventory lie | Backend availability checks |
| Unauthorized order | SDK approval + backend grant |
| Duplicate order | Draft status + idempotency key + single-use grant |
| Stale confirmation | Draft version + cart fingerprint + staleness |
| Cross-session access | Session-scoped store; `DRAFT_NOT_FOUND` on mismatch |
| Secret leakage | Env-only key, redaction, safe errors |
| Model hallucination | Tool-first instructions, authoritative panels, tests |
| Runaway cost | `maxTurns`, input length limit, tool timeouts |

---

## 13. Concurrency and atomicity

- Node.js runs JavaScript on one thread. Synchronous service methods cannot
  interleave.
- All in-memory mutations are synchronous and complete before returning.
- `orderService.placeOrder` performs its check-and-commit without `await`.
- The runner sets `toolCallConcurrency: 1` so multiple tool
  calls in one model turn do not race on cart state.
- If a future store is asynchronous, add a transaction or per-session mutex and
  update this document and the tests.
- Do not rely on timing or `setTimeout` for correctness.

---

## 14. Configuration

Configuration is loaded once at startup and validated with Zod.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes | none | Gemini provider authentication |
| `GEMINI_MODEL` | Yes | `.env.example` default | Configurable Gemini model identifier |
| `LOG_LEVEL` | No | `info` | Log verbosity |

Rules:

- Do not read `process.env` directly outside `src/config/env.ts`.
- Do not print the API key, even when validation fails.
- Do not hardcode a model name in source.
- Tests construct services directly and do not require environment variables.

---

## 15. Extensibility

The MVP intentionally avoids infrastructure. Future extensions should fit the
existing boundaries:

| Future extension | Where it fits | Required change |
| --- | --- | --- |
| Persistent store | `SessionStore` interface + adapter | Async transaction/lock for order placement |
| Multiple restaurants | Restaurant ID in context and menu service | Tenant-scoped data and session |
| Real inventory | Availability service + reservation service | Reservation semantics and expiry |
| Payment | New service behind a new approved tool | New security review |
| Web/mobile client | New interface layer over the same runner/services | Do not move business rules into the client |
| Streaming | Runner streaming API + CLI renderer | Preserve authoritative panels |
| Multi-agent | Agent orchestration layer | Do not let specialists bypass services |
| MCP integration | Tool adapter layer | Treat external data as untrusted |
| Evals | Test/eval harness with a live model | Keep CI deterministic; live evals opt-in |

Do not implement these without a new decision record and human approval.

---

## 16. Directory structure (current and planned)

```text
TableMate-agent/
  AGENTS.md
  README.md
  package.json
  tsconfig.json
  tsconfig.build.json          # Phase 0
  vitest.config.ts             # Phase 0
  .env.example                 # Phase 0
  docs/
    PRD.md
    ARCHITECTURE.md
    AGENT_DESIGN.md
    IMPLEMENTATION_PLAN.md
    TECHNICAL_DECISIONS.md
    TESTING_STRATEGY.md
  src/
    index.ts
    config/env.ts
    config/log-level.ts
    domain/{types,money,errors}.ts
    data/menu.ts
    services/*.service.ts
    session/{session-store,session-context,conversation-session-store}.ts
    agent/{waiter-agent,instructions,runner}.ts
    agent/tools/*.ts
    cli/{repl,render,approval}.ts
    logging/logger.ts
  tests/
    unit/
    integration/
    agent/
    security/
    cli/
```

The following files exist today: `src/index.ts`, `src/config/log-level.ts`,
`src/config/env.ts`, `src/logging/logger.ts`, `src/domain/types.ts`,
`src/domain/errors.ts`, `src/data/menu.ts`, `src/services/menu.service.ts`,
`src/session/conversation-session-store.ts`, `src/agent/instructions.ts`,
`src/agent/waiter-agent.ts`, `src/agent/runner.ts`,
`tests/setup.ts`, `tests/unit/config/env.test.ts`,
`tests/unit/logging/logger.test.ts`, `tests/unit/domain/types.test.ts`,
`tests/unit/domain/errors.test.ts`, `tests/unit/data/menu.test.ts`,
`tests/unit/services/menu.service.test.ts`,
`tests/unit/session/conversation-session-store.test.ts`, and
`tests/unit/agent/runner.test.ts`. Other modules in the tree remain planned,
not a claim about the current repository.

---

## 17. Verification notes

The following capabilities were verified in installed `ai@7.0.179` and
`@ai-sdk/google@4.0.124` declarations and exercised by tests:

- `ToolLoopAgent` accepts a language model, instructions, keyed tool set,
  `stopWhen`, and `toolCallConcurrency`.
- `tool()` accepts Zod `inputSchema`, `execute`, and strict mode; tool names
  come from keys in the registered tool set.
- Agent `generate()` accepts `ModelMessage[]`, returns tool calls/results, and
  exposes generated `responseMessages` for process-local conversation history.
- `MockLanguageModelV4` from `ai/test` supports deterministic provider-free
  agent behavior tests.
- The Google provider accepts a model identifier and explicit API key through
  `createGoogleGenerativeAI`.
- Vitest `5.1.1` runs on Node `v22.23.1` with TypeScript `7.0.2`.

Order approval and resumption remain unimplemented; verify the current AI SDK
approval flow against installed types when that milestone is approved.

# Architecture

## Services

```mermaid
flowchart LR
  Browser[React + Vite] -->|conversation token| Agent[Agent API]
  Agent -->|Gemini tool calls| Gemini[Gemini API]
  Agent -->|Streamable HTTP + service credential| MCP[MCP server]
  MCP -->|user scoped HTTP| Commerce[Commerce API]
  Agent -->|conversation persistence| DB[(PostgreSQL)]
  Commerce -->|Prisma| DB
  MCP -->|health + tool calls| Commerce
```

The browser holds a random conversation access token. The agent stores only its SHA-256 hash and checks the token on conversation, profile, cart, order, and chat routes. The browser never receives `INTERNAL_API_SECRET` or `MCP_AUTH_SECRET`.

## Commerce API

`apps/api/src/app.ts` mounts the profile, restaurant, menu, cart, and order routes. Route handlers use Prisma and enforce the stored user profile at cart mutation, preview, and confirmation time. A preview creates a short lived `OrderConfirmation` record. Confirmation checks the token, expiry, cart version, total, restaurant state, restrictions, and delivery fields in one serializable transaction before creating an order.

Jain orders require a vegetarian dish explicitly marked `jainFriendly`. Vegan orders require `VERIFIED_VEGAN`. When a user has saved allergens, dish allergen data must be verified before cart or checkout operations.

## MCP server

`apps/mcp-server/src/index.ts` provides eleven tools using the official TypeScript MCP SDK and Streamable HTTP. Each MCP session captures one user ID when initialized. All MCP requests require `x-mcp-server-secret`; an optional `MCP_AUTH_SECRET` can separate this credential from the API internal secret.

## Agent and conversations

`apps/agent/src/server.ts` owns conversation tokens, expiry, revocation, and concurrency leases. `gemini-agent.ts` discovers MCP tools, calls Gemini, executes MCP calls, and records tool calls and tool results. The agent rejects `confirm_order` unless the current message is an explicit approval and the stored preview token is valid. Cart changes invalidate the preview. Evaluation dependencies can record calls without changing normal behavior.

The conversation store persists Gemini history, pending preview state, expiry, and lease ownership. Conversation state is isolated by a UUID and bearer token.

## Browser client

`apps/web` is a Vite React client. It creates or restores a conversation, loads its saved profile, and uses authenticated agent routes for chat, profile, cart, order history, restaurant search, and menus. Cart changes and checkout requests go through the assistant. The UI only offers its confirmation action while the server reports a valid pending preview.

Gemini streaming is not exposed by the current backend. The browser shows a progressive loading indicator while the regular chat request is running.

## Data

The original 120 restaurant and 3,000 dish records are in `dataset/twiggy_genie_v1`; the 40 original scenarios are loaded from its `intents.json`. Prisma schema and migrations are in `prisma/`. The live evaluation runner only connects to `twiggy_genie_test` and requires the expected dataset counts before it begins.

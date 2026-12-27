# API reference

The Commerce API listens on port 5000 by default. The Agent API listens on 5002. JSON request bodies are required for mutation routes.

## Agent API

Conversation scoped routes require the `x-conversation-token` returned by conversation creation. Use the same conversation ID and token for later requests.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Agent health check. |
| `POST /api/conversations` | Create an anonymous persisted conversation and user. |
| `GET /api/conversations/:id` | Load visible conversation messages and whether a preview is pending. |
| `POST /api/chat` | Send `{ "conversationId": "…", "message": "…" }`; returns `reply` and `confirmationPending`. |
| `POST /api/conversations/:id/revoke` | Revoke the conversation token. |
| `GET /api/conversations/:id/profile` | Read the current profile. |
| `PATCH /api/conversations/:id/profile` | Update diet, allergens, city, budget, address, or coordinates. |
| `GET /api/conversations/:id/cart` | Read cart items and subtotal. |
| `GET /api/conversations/:id/orders` | Read recent orders. |
| `GET /api/conversations/:id/restaurants?city=…` | Search restaurants. |
| `GET /api/conversations/:id/restaurants/:restaurantId/menu` | Read a menu with optional filters. |

Example chat request:

```bash
curl -X POST "$AGENT_URL/api/chat" \
  -H 'Content-Type: application/json' \
  -H 'x-conversation-token: <conversation-token>' \
  -d '{"conversationId":"<conversation-id>","message":"Find a vegetarian dinner under ₹350"}'
```

The internal evaluation route `POST /internal/conversations` requires `x-internal-api-secret` and accepts an existing user ID. It exists for controlled server side tooling and should not be exposed to the public internet.

## Commerce API

Commerce routes currently identify a user through `x-user-id`. The Agent service adds this header after validating the browser conversation token. Keep port 5000 on a private network.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Database connectivity check. |
| `POST /internal/users` | Provision an agent user; requires `x-internal-api-secret`. |
| `GET /api/profile` | Read profile; requires both user ID and internal secret. |
| `PATCH /api/profile` | Update profile; requires both user ID and internal secret. |
| `GET /api/restaurants` | Search by city, cuisine, open state, rating, or vegetarian availability. |
| `GET /api/restaurants/:id/menu` | Read/filter menu. Allergen exclusion returns only verified allergen records. |
| `POST /api/cart` | Create or retrieve a cart. |
| `GET /api/cart` | Read cart and subtotal. |
| `POST /api/cart/items` | Add `{ "dishId": "D0001", "quantity": 1 }`. |
| `PATCH /api/cart/items/:itemId` | Set an item quantity. |
| `DELETE /api/cart/items/:itemId` | Remove an item. |
| `POST /api/orders/preview` | Create a five minute order preview. This does not place an order. |
| `POST /api/orders/confirm` | Confirm a valid preview token. Only the agent or trusted backend should call this after explicit approval. |
| `GET /api/orders` | List recent orders for the user. |
| `GET /api/orders/:orderId` | Read an order and status history. |
| `POST /api/orders/:orderId/simulate-next-status` | Demo-only status progression. |

Profile diet values are `unspecified`, `veg`, `jain`, `egg`, `nonveg`, and `vegan`. Address coordinates are optional profile fields but both are required to produce a delivery estimate. A saved allergy blocks checkout when allergen information is unknown.

## Errors

Invalid input returns `400`; missing or invalid conversation/MCP credentials return `401`; missing resources return `404`; expired or revoked conversations return `410`; stale previews and closed restaurants return `409`; dietary, allergen, and vegan safety violations return `403`; budget violations return `422`. The Agent API does not return internal secrets or raw database errors to the browser.

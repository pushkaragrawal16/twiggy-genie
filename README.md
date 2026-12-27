# Twiggy Genie

Twiggy Genie is an AI food ordering assistant for India. A React client talks to a persistent Gemini conversation service. The agent uses an authenticated MCP Streamable HTTP server to discover restaurants, read menus, manage a cart, preview an order, and retrieve order status. Commerce rules remain in the API and PostgreSQL.

## What is included

- 120 restaurants and 3,000 dishes from `dataset/twiggy_genie_v1`.
- Commerce API with cart, profile, dietary, allergen, budget, checkout, and order status routes.
- Eleven MCP tools over Streamable HTTP, with server credential checks and user scoped sessions.
- Gemini tool calling and persistent, token protected conversations.
- Explicit preview and approval flow. Evaluation runs always force order confirmation dry-run.
- Responsive dark React interface with chat, menu discovery, profile editing, cart, and order history.
- Vitest suites and a live evaluation runner for the 40 original intent scenarios plus an independent injection fixture.

## Requirements

- Node.js 24 or later and npm.
- PostgreSQL 16 for local development and a separate `twiggy_genie_test` database for tests.
- A Gemini API key for chat and live evaluations.

## Local setup

```bash
npm ci
cp .env.example .env
```

Replace every placeholder in `.env`. Use a long random value for `INTERNAL_API_SECRET`; set `MCP_AUTH_SECRET` to a different long random value. Keep this file out of git and never paste its contents into issues or reports.

Start local PostgreSQL:

```bash
docker compose up -d postgres
```

Create the isolated test database once if it does not exist:

```bash
createdb -h localhost -p 5433 -U twiggy twiggy_genie_test
```

Apply migrations to the development database by running `npx prisma migrate deploy` with `DATABASE_URL` set to `twiggy_genie`. To prepare the test database, temporarily set `DATABASE_URL` in `.env` to the `twiggy_genie_test` URL, run the same migration command, and then restore the development URL. Import the supplied dataset into the development database:

```bash
npx tsx apps/api/src/scripts/import-dataset.ts
```

Import the dataset into `twiggy_genie_test` as well before running integration tests or evaluations. The import script checks the expected 120 restaurant and 3,000 dish counts. It does not reset either database.

Build and test:

```bash
npm run build
npm test
```

All automated suites require `TEST_DATABASE_URL` to name exactly `twiggy_genie_test`. They do not reset the database.

## Run locally

Set these service URLs in `.env` for the default local ports:

```dotenv
COMMERCE_API_URL=http://localhost:5000
MCP_SERVER_URL=http://localhost:5001/mcp
VITE_AGENT_API_URL=http://localhost:5002
CORS_ORIGIN=http://localhost:5173
ORDER_CONFIRMATION_DRY_RUN=true
```

Start each workspace in its own terminal:

```bash
npm run dev --workspace @twiggy/api
npm run dev --workspace @twiggy/mcp-server
npm run dev --workspace @twiggy/agent
npm run dev --workspace @twiggy/web
```

Open `http://localhost:5173`. The agent API is on port 5002, the MCP endpoint is on port 5001, and the Commerce API is on port 5000. The API should remain on a trusted local or private network; the browser uses token protected agent routes.

For real order placement outside evaluation, review the order flow and set `ORDER_CONFIRMATION_DRY_RUN=false` deliberately. A user must still approve the current displayed preview.

## Evaluation

Run the requested smoke scenarios (4 and 8):

```bash
npm run eval:smoke --workspace @twiggy/agent
```

Run all 40 original scenarios and independent scenario 41 sequentially:

```bash
npm run eval --workspace @twiggy/agent
```

Run selected scenarios:

```bash
npm run eval:scenario --workspace @twiggy/agent -- --scenario 1,4,8,41
```

The runner verifies the database name and dataset counts, sets `DATABASE_URL` to the test URL, enables dry-run confirmation, starts the API, MCP, and agent servers on ephemeral loopback ports, and stores JSON reports in `apps/agent/evaluations/reports/`. It provisions unique scenario users with the original diet, allergens, city, and optional budget. Synthetic delivery coordinates are added only for scenarios that expect checkout. See [docs/EVALUATION.md](docs/EVALUATION.md).

## Documentation

- [Architecture](ARCHITECTURE.md)
- [API reference](docs/API.md)
- [MCP setup and client examples](docs/MCP.md)
- [Evaluation runner](docs/EVALUATION.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Demo script](docs/DEMO_SCRIPT.md)

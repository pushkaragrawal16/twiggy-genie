# Deployment

Deployment files are prepared but nothing has been deployed. `docker-compose.deploy.yml` runs PostgreSQL, Commerce API, MCP server, Agent API, and the static React frontend. The Commerce API is only exposed on the private Compose network. Put the Agent and MCP services behind a TLS reverse proxy before accepting external traffic.

## Required environment

Create a deployment secret store or protected environment file outside source control. Set:

- `POSTGRES_PASSWORD`, `POSTGRES_USER`, and `POSTGRES_DB`.
- `DATABASE_URL` pointing at the `database` Compose service, for example `postgresql://<user>:<encoded-password>@database:5432/<database>`.
- `INTERNAL_API_SECRET` and a separate `MCP_AUTH_SECRET`.
- `GEMINI_API_KEY` and optionally `GEMINI_MODEL`.
- `CORS_ORIGIN` to the exact browser origin served by the frontend.
- `VITE_AGENT_API_URL` to the public HTTPS origin of the Agent API. This is baked into the frontend bundle at build time.
- Optional `WEB_BIND_ADDRESS`, `AGENT_BIND_ADDRESS`, and `MCP_BIND_ADDRESS` to control host bindings. Defaults bind these ports to loopback.

Never place production credentials in `.env.example`, Docker build args, image layers, or source control. Compose injects the runtime secrets as environment variables.

## Build and start

After setting the environment values, run:

```bash
docker compose -f docker-compose.deploy.yml build
docker compose -f docker-compose.deploy.yml up -d database
docker compose -f docker-compose.deploy.yml run --rm api npx prisma migrate deploy
docker compose -f docker-compose.deploy.yml up -d
```

The migrations create the schema. Import the supplied 120 restaurant and 3,000 dish records only when the target database is intended to contain the demo dataset:

```bash
docker compose -f docker-compose.deploy.yml run --rm api npx tsx apps/api/src/scripts/import-dataset.ts
```

This import is not part of container startup. It uses upserts from the original dataset and should be run deliberately in a fresh demo database.

## Service configuration

- PostgreSQL uses a persistent named volume and an `pg_isready` health check.
- Commerce API waits for PostgreSQL and checks `/health` before becoming healthy.
- MCP waits for the API and checks `/health`.
- Agent waits for API and MCP, uses the supplied service URLs, and checks `/health`.
- Nginx serves the Vite build on port 8080 and has `/healthz`.
- CORS is configured on the Agent API with an exact comma-separated origin allowlist. It does not protect non-browser callers; conversation tokens remain required for conversation scoped routes.
- MCP requests require `x-mcp-server-secret`. Do not publish the API or internal user provisioning routes.

## TLS and network boundary

Terminate TLS at a reverse proxy or load balancer. Forward the browser origin to the Agent service and set `CORS_ORIGIN` to that exact HTTPS origin. If external MCP clients need access, expose MCP through TLS and a private authenticated gateway; do not expose the raw Commerce API. Set `MCP_BIND_ADDRESS=0.0.0.0` only when the proxy or network requires access from outside the Docker host.

The current Commerce API uses `x-user-id` as its user selector. The browser is protected by the conversation-token proxy, but the API itself is not a public end-user authentication service. Production deployments must keep it private and should place a trusted identity boundary in front of direct MCP clients. No authentication is bypassed by the deployment configuration.

## Build commands

Local production builds:

```bash
npm run build
npm run preview --workspace @twiggy/web
```

Container logs and health:

```bash
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs --tail=100 api mcp agent web
```

No cloud resources or deployments are created by these files.

# MCP compatibility

Twiggy Genie serves Streamable HTTP at `http://localhost:5001/mcp` by default. MCP initialization, tool discovery, input schemas, request errors, per-session user binding, and the required service credential are covered by the MCP workspace tests. All eleven tools are discovered through the official TypeScript SDK.

Every request to `/mcp` must include:

- `x-mcp-server-secret`: `MCP_AUTH_SECRET`, or `INTERNAL_API_SECRET` when no separate MCP secret is configured.
- `x-user-id`: a provisioned development user ID when initializing a new session. Session identity is captured at initialization and cannot be changed by later requests.

The health route `/health` is public and contains no user data. Keep the MCP port private or behind TLS and an authenticated gateway. The local `x-user-id` approach is intended for controlled development and demos.

## MCP Inspector

The CLI supports custom HTTP headers. Set `MCP_AUTH_SECRET` in your shell from your local secret manager, then run:

```bash
npx @modelcontextprotocol/inspector --cli \
  http://localhost:5001/mcp \
  --transport http \
  --method tools/list \
  --header "x-mcp-server-secret:${MCP_AUTH_SECRET}" \
  --header "x-user-id:demo-user"
```

The command lists tools without showing the credential. For the browser Inspector, enter the URL and both headers in its connection settings. See the [Inspector CLI documentation](https://github.com/modelcontextprotocol/inspector/blob/main/clients/cli/README.md).

## Claude Desktop

Claude Desktop's local config starts a stdio process. Use `mcp-remote` as the stdio bridge to the local Streamable HTTP endpoint. Add this entry to `claude_desktop_config.json`, set the two environment values in the Desktop process environment, and restart Claude Desktop:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://localhost:5001/mcp",
        "--no-oauth",
        "--header",
        "x-mcp-server-secret:${MCP_AUTH_SECRET}",
        "--header",
        "x-user-id:${MCP_USER_ID}"
      ],
      "env": {
        "MCP_AUTH_SECRET": "<read from your local secret store>",
        "MCP_USER_ID": "demo-user"
      }
    }
  }
}
```

Keep the real credential in OS protected storage and outside checked-in config. The `mcp-remote` project documents this local-to-remote bridge and header support in its [custom headers section](https://github.com/punkpeye/mcp-remote#custom-headers). Claude Desktop also supports remote connectors; an internet-hosted connector must be reachable by Claude over HTTPS, and its auth and extra headers are configured in the connector UI. See Anthropic's [remote MCP connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

## Cursor

Create `.cursor/mcp.json` in the project. Cursor interpolates environment variables in the header values; set `MCP_AUTH_SECRET` in the environment from which Cursor starts.

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:5001/mcp",
      "headers": {
        "x-mcp-server-secret": "${env:MCP_AUTH_SECRET}",
        "x-user-id": "demo-user"
      }
    }
  }
}
```

Reload the Cursor window after saving the file. Cursor documents project and user config locations and environment interpolation in its [MCP configuration guide](https://cursor.com/docs/context/mcp).

## Server checks

- An unauthenticated `POST`, `GET`, or `DELETE` to `/mcp` receives `401`.
- A valid `initialize` request returns a Streamable HTTP session.
- `tools/list` returns 11 tools with JSON input schemas.
- MCP sessions retain the user identity supplied when initialized.
- Cart, order, and profile tools call the Commerce API using that session's identity.
- Tool failures return MCP `isError` results; the agent records both the tool call and result.

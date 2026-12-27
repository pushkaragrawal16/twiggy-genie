import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from
  "@modelcontextprotocol/sdk/client/streamableHttp.js";

export async function connectTestClient(
  baseUrl: string,
  userId?: string
) {
  const client = new Client({
    name: "twiggy-isolation-test",
    version: "1.0.0",
  });

  const headers: Record<string, string> = {};
  const mcpSecret = process.env.MCP_AUTH_SECRET ?? process.env.INTERNAL_API_SECRET;

  if (!mcpSecret) {
    throw new Error("MCP_AUTH_SECRET or INTERNAL_API_SECRET is required for MCP tests");
  }
  headers["x-mcp-server-secret"] = mcpSecret;

  if (userId) {
    headers["x-user-id"] = userId;
  }

  const transport = new StreamableHTTPClientTransport(
    new URL(`${baseUrl}/mcp`),
    {
      requestInit: { headers },
    }
  );

  await client.connect(transport);

  return client;
}

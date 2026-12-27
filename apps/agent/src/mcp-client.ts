
import "dotenv/config";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export async function createMcpClient(userId: string) {
  const mcpServerUrl =
    process.env.MCP_SERVER_URL ?? "http://localhost:5001/mcp";
  const mcpSecret = process.env.MCP_AUTH_SECRET ?? process.env.INTERNAL_API_SECRET;
  if (!mcpSecret) {
    throw new Error("MCP_AUTH_SECRET or INTERNAL_API_SECRET is required");
  }

  const client = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0",
  });

  const transport = new StreamableHTTPClientTransport(
    new URL(mcpServerUrl),
    {
      requestInit: {
        headers: {
          "x-user-id": userId,
          "x-mcp-server-secret": mcpSecret,
        },
      },
    }
  );

  await client.connect(transport);

  return client;
}

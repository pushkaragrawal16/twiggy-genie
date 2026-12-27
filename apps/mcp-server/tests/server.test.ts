import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from
  "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";

let app: Express;
let httpServer: Server;
let client: Client;
let baseUrl: string;

beforeAll(async () => {
  process.env.MCP_PORT = "0";

  const module = await import("../src/index.js");
  app = module.app;

  httpServer = app.listen(0);

  await new Promise<void>((resolve, reject) => {
    httpServer.once("listening", resolve);
    httpServer.once("error", reject);
  });

  const address = httpServer.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine test server address");
  }

  baseUrl = `http://127.0.0.1:${address.port}`;

  client = new Client({
    name: "twiggy-mcp-test-client",
    version: "1.0.0",
  });

  const transport = new StreamableHTTPClientTransport(
    new URL(`${baseUrl}/mcp`),
    {
      requestInit: {
        headers: {
          "x-user-id": "mcp-test-user",
          "x-mcp-server-secret": process.env.MCP_AUTH_SECRET ?? process.env.INTERNAL_API_SECRET ?? "",
        },
      },
    }
  );

  await client.connect(transport);
});

afterAll(async () => {
  await client?.close();
  await new Promise<void>((resolve) => {
    if (!httpServer?.listening) return resolve();
    httpServer.close(() => resolve());
  });
});

describe("Twiggy MCP Server", () => {
  it("returns a healthy status", async () => {
    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "healthy",
      service: "twiggy-mcp-server",
    });
  });

  it("rejects Streamable HTTP sessions without the server credential", async () => {
    const response = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });

    expect(response.status).toBe(401);
  });

  it("establishes an MCP session and discovers all 12 tools", async () => {
    const result = await client.listTools();

    const names = result.tools.map((tool) => tool.name);

    expect(names).toHaveLength(12);

    expect(names).toEqual(
      expect.arrayContaining([
        "search_restaurants",
        "get_restaurant_menu",
        "get_cart",
        "request_budget_override",
        "add_to_cart",
        "update_cart_item",
        "remove_from_cart",
        "preview_order",
        "confirm_order",
        "get_order_status",
        "get_user_profile",
        "update_user_profile",
      ])
    );
  });

  it("requires confirmation before order placement in tool instructions", async () => {
    const result = await client.listTools();

    const confirmTool = result.tools.find(
      (tool) => tool.name === "confirm_order"
    );

    expect(confirmTool).toBeDefined();
    expect(confirmTool?.description?.toLowerCase()).toContain(
  "explicitly approved the displayed order preview"
);
  });

  it("advertises Jain as a supported saved diet", async () => {
    const result = await client.listTools();
    const profileTool = result.tools.find((tool) => tool.name === "update_user_profile");
    const schema = profileTool?.inputSchema as {
      properties?: { diet?: { enum?: string[] } };
    };
    expect(schema.properties?.diet?.enum).toContain("jain");
  });
});

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { randomUUID } from "node:crypto";
import type { Express } from "express";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from
  "@modelcontextprotocol/sdk/client/streamableHttp.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is required");
}

if (new URL(testDatabaseUrl).pathname.slice(1) !== "twiggy_genie_test") {
  throw new Error("Refusing to run against a non-test database");
}

process.env.DATABASE_URL = testDatabaseUrl;

const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const userAId = `mcp-cart-a-${suffix}`;
const userBId = `mcp-cart-b-${suffix}`;

let apiServer: Server;
let mcpServer: Server;
let apiBaseUrl: string;
let mcpBaseUrl: string;

let userAClient: Client;
let userBClient: Client;

let userAHeaders: Record<string, string>;

let prisma: typeof import("../../api/src/lib/prisma.js")["prisma"];

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine server port");
  }

  return address.port;
}

async function closeServer(server?: Server) {
  if (!server?.listening) return;

  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function parseToolResult(result: {
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}) {
  const text = result.content
    .filter((item) => item.type === "text")
    .map((item) => item.text ?? "")
    .join("\n");

  if (result.isError) {
    throw new Error(text || "MCP tool call failed");
  }

  return JSON.parse(text);
}

beforeAll(async () => {
  const apiModule = await import("../../api/src/app.js");
  const prismaModule = await import("../../api/src/lib/prisma.js");

  prisma = prismaModule.prisma;

  const apiApp: Express = apiModule.default;
  apiServer = apiApp.listen(0);
  const apiPort = await listen(apiServer);

  apiBaseUrl = `http://127.0.0.1:${apiPort}`;

  await prisma.user.createMany({
    data: [
      {
        id: userAId,
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
        defaultBudget: 500,
      },
      {
        id: userBId,
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
        defaultBudget: 500,
      },
    ],
  });

  process.env.COMMERCE_API_URL = apiBaseUrl;

  const mcpModule = await import("../src/index.js");
  const mcpApp: Express = mcpModule.app;

  mcpServer = mcpApp.listen(0);
  const mcpPort = await listen(mcpServer);

  mcpBaseUrl = `http://127.0.0.1:${mcpPort}`;

  const mcpSecret = process.env.MCP_AUTH_SECRET ?? process.env.INTERNAL_API_SECRET;
  if (!mcpSecret) throw new Error("MCP test credential is missing");
  userAHeaders = {
    "x-user-id": userAId,
    "x-mcp-server-secret": mcpSecret,
  };

  userAClient = new Client({
    name: "twiggy-cart-isolation-a",
    version: "1.0.0",
  });

  userBClient = new Client({
    name: "twiggy-cart-isolation-b",
    version: "1.0.0",
  });

  await userAClient.connect(
    new StreamableHTTPClientTransport(
      new URL(`${mcpBaseUrl}/mcp`),
      { requestInit: { headers: userAHeaders } }
    )
  );

  await userBClient.connect(
    new StreamableHTTPClientTransport(
      new URL(`${mcpBaseUrl}/mcp`),
      {
        requestInit: {
          headers: {
            "x-user-id": userBId,
            "x-mcp-server-secret": mcpSecret,
          },
        },
      }
    )
  );
}, 30000);

afterAll(async () => {
  await userAClient?.close().catch(() => {});
  await userBClient?.close().catch(() => {});

  if (prisma) {
    await prisma.cartItem.deleteMany({
      where: {
        cart: {
          userId: { in: [userAId, userBId] },
        },
      },
    });

    await prisma.cart.deleteMany({
      where: {
        userId: { in: [userAId, userBId] },
      },
    });

    await prisma.user.deleteMany({
      where: {
        id: { in: [userAId, userBId] },
      },
    });

    await prisma.$disconnect();
  }

  await closeServer(mcpServer);
  await closeServer(apiServer);
}, 30000);

describe("MCP cart isolation through Commerce API", () => {
  it("adds a dish to User A's cart", async () => {
    const result = await userAClient.callTool({
      name: "add_to_cart",
      arguments: {
        dishId: "D0001",
        quantity: 1,
      },
    });

    const data = parseToolResult(result);

    expect(JSON.stringify(data)).toContain("D0001");
  });

  it("issues a budget override through the authenticated MCP operation", async () => {
    const result = await userAClient.callTool({
      name: "request_budget_override",
      arguments: {
        dishId: "D0001",
        quantity: 1,
      },
    });

    const data = parseToolResult(result);
    expect(data.budgetOverrideToken).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(data.dishId).toBe("D0001");
    expect(data.quantity).toBe(1);
    expect(data.projectedSubtotal).toBe(686);
  });

  it("does not expose User A's cart to User B", async () => {
    const result = await userBClient.callTool({
      name: "get_cart",
      arguments: {},
    });

    expect(result.isError).toBe(true);
    expect(
      result.content.map((item) =>
        item.type === "text" ? item.text : ""
      ).join("\n")
    ).toContain("Cart not found");
  });

  it("keeps User A's session bound to User A after its identity header changes", async () => {
    userAHeaders["x-user-id"] = userBId;

    const result = await userAClient.callTool({
      name: "get_cart",
      arguments: {},
    });

    const data = parseToolResult(result);

    expect(JSON.stringify(data)).toContain("D0001");
    expect(JSON.stringify(data)).toContain(userAId);
  });
});

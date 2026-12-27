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

const databaseUrl = process.env.TEST_DATABASE_URL;

if (!databaseUrl) {
  throw new Error("TEST_DATABASE_URL is required");
}

if (new URL(databaseUrl).pathname.slice(1) !== "twiggy_genie_test") {
  throw new Error("Refusing to run against a non-test database");
}

process.env.DATABASE_URL = databaseUrl;

const userId = `mcp-restaurant-${randomUUID().replaceAll("-", "").slice(0, 12)}`;

let prisma: typeof import("../../api/src/lib/prisma.js")["prisma"];
let apiServer: Server;
let mcpServer: Server;
let client: Client;

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Could not determine server address");
  }

  return address.port;
}

function parseResult(result: {
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}) {
  const text = result.content
    .filter((item) => item.type === "text")
    .map((item) => item.text ?? "")
    .join("\n");

  if (result.isError) {
    throw new Error(text || "MCP tool failed");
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

  await prisma.user.create({
    data: {
      id: userId,
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      defaultBudget: 500,
    },
  });

  process.env.COMMERCE_API_URL = `http://127.0.0.1:${apiPort}`;

  const mcpModule = await import("../src/index.js");
  const mcpApp: Express = mcpModule.app;

  mcpServer = mcpApp.listen(0);
  const mcpPort = await listen(mcpServer);

  client = new Client({
    name: "twiggy-restaurant-tools-test",
    version: "1.0.0",
  });

  await client.connect(
    new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${mcpPort}/mcp`),
      {
        requestInit: {
          headers: {
            "x-user-id": userId,
            "x-mcp-server-secret": process.env.MCP_AUTH_SECRET ?? process.env.INTERNAL_API_SECRET ?? "",
          },
        },
      }
    )
  );
}, 30000);

afterAll(async () => {
  await client?.close().catch(() => {});

  if (prisma) {
    await prisma.cartItem.deleteMany({
      where: { cart: { userId } },
    });

    await prisma.cart.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  }

  for (const server of [mcpServer, apiServer]) {
    if (server?.listening) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  }
}, 30000);

describe("Restaurant and menu MCP tools", () => {
  it("searches restaurants by city", async () => {
    const result = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru" },
    });

    const data = parseResult(result);

    expect(JSON.stringify(data)).toContain("R001");
  });

  it("filters restaurants by minimum rating", async () => {
    const result = await client.callTool({
      name: "search_restaurants",
      arguments: {
        city: "Bengaluru",
        minRating: 4,
      },
    });

    const data = parseResult(result);
    const restaurants = data.restaurants ?? data;

    expect(Array.isArray(restaurants)).toBe(true);

    for (const restaurant of restaurants) {
      expect(restaurant.rating).toBeGreaterThanOrEqual(4);
    }
  });

  it("retrieves the menu for R001", async () => {
    const result = await client.callTool({
      name: "get_restaurant_menu",
      arguments: { restaurantId: "R001" },
    });

    const data = parseResult(result);

    expect(JSON.stringify(data)).toContain("D0001");
    expect(JSON.stringify(data)).toContain("Mysore Masala Dosa");
  });

  it("filters the menu to vegetarian dishes", async () => {
    const result = await client.callTool({
      name: "get_restaurant_menu",
      arguments: {
        restaurantId: "R001",
        vegType: "veg",
      },
    });

    const data = parseResult(result);
    const dishes = data.dishes ?? data.menu ?? [];

    expect(dishes.length).toBeGreaterThan(0);

    for (const dish of dishes) {
      expect(dish.vegType).toBe("veg");
    }
  });

  it("rejects an invalid spice level", async () => {
    const result = await client.callTool({
      name: "get_restaurant_menu",
      arguments: {
        restaurantId: "R001",
        maxSpice: 6,
      },
    });

    expect(result.isError).toBe(true);

    const message = result.content
      .map((item) => item.type === "text" ? item.text : "")
      .join("\n");

    expect(message).toContain("maxSpice");
    expect(message).toContain("<=5");
  });

  it("rejects an invalid vegetarian type", async () => {
    const result = await client.callTool({
      name: "get_restaurant_menu",
      arguments: {
        restaurantId: "R001",
        vegType: "vegan",
      },
    });

    expect(result.isError).toBe(true);

    const message = result.content
      .map((item) => item.type === "text" ? item.text : "")
      .join("\n");

    expect(message).toContain("vegType");
    expect(message).toContain("veg");
  });
});

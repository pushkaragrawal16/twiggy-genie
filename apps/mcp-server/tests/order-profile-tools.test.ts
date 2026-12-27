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

const userId = `mcp-order-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const dishId = "D0001";
const restaurantId = "R001";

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
  const message = result.content
    .filter((item) => item.type === "text")
    .map((item) => item.text ?? "")
    .join("\n");

  if (result.isError) {
    throw new Error(message || "MCP tool failed");
  }

  return JSON.parse(message);
}

async function expectMcpError(
  promise: Promise<{
    content: Array<{ type: string; text?: string }>;
    isError?: boolean;
  }>
) {
  const result = await promise;
  expect(result.isError).toBe(true);
  return result.content
    .filter((item) => item.type === "text")
    .map((item) => item.text ?? "")
    .join("\n");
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
      diet: "nonveg",
      allergens: [],
      city: "Mumbai",
      address: "MCP integration test address",
      addressLat: 19.076,
      addressLng: 72.8777,
      defaultBudget: 1000,
    },
  });

  const cart = await prisma.cart.create({
    data: {
      userId,
      restaurantId,
    },
  });

  const originalDish = await prisma.dish.findUniqueOrThrow({
    where: { id: dishId },
  });

  await prisma.dish.update({
    where: { id: dishId },
    data: {
      allergenInfoStatus: "VERIFIED",
      allergens: [],
      veganStatus: "UNKNOWN",
    },
  });

  await prisma.cartItem.create({
    data: {
      cartId: cart.id,
      dishId,
      quantity: 1,
      unitPrice: originalDish.price,
    },
  });

  process.env.COMMERCE_API_URL = `http://127.0.0.1:${apiPort}`;

  const mcpModule = await import("../src/index.js");
  const mcpApp: Express = mcpModule.app;

  mcpServer = mcpApp.listen(0);
  const mcpPort = await listen(mcpServer);

  client = new Client({
    name: "twiggy-order-profile-test",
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
    await prisma.order.deleteMany({ where: { userId } });
    await prisma.orderConfirmation.deleteMany({ where: { userId } });

    const cart = await prisma.cart.findUnique({
      where: { userId },
    });

    if (cart) {
      await prisma.cartItem.deleteMany({
        where: { cartId: cart.id },
      });

      await prisma.cart.delete({
        where: { id: cart.id },
      });
    }

    await prisma.user.deleteMany({
      where: { id: userId },
    });

    await prisma.dish.update({
      where: { id: dishId },
      data: {
        allergenInfoStatus: "UNKNOWN",
        veganStatus: "UNKNOWN",
      },
    });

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

describe("MCP order and profile tools", () => {
  it("reads and updates the authenticated user's profile", async () => {
    const initialResult = await client.callTool({
      name: "get_user_profile",
      arguments: {},
    });

    const initial = parseResult(initialResult);

    expect(initial.profile.id).toBe(userId);
    expect(initial.profile.diet).toBe("nonveg");

    const updateResult = await client.callTool({
      name: "update_user_profile",
      arguments: {
        diet: "veg",
        allergens: ["peanuts"],
        city: "Bengaluru",
        defaultBudget: 800,
      },
    });

    const updated = parseResult(updateResult);

    expect(updated.profile.diet).toBe("veg");
    expect(updated.profile.allergens).toContain("peanut");
    expect(updated.profile.city).toBe("Bengaluru");
    expect(updated.profile.defaultBudget).toBe(800);

    const savedResult = await client.callTool({
      name: "get_user_profile",
      arguments: {},
    });

    const saved = parseResult(savedResult);

    expect(saved.profile.diet).toBe("veg");
    expect(saved.profile.city).toBe("Bengaluru");

    // Restore the profile needed for the order test.
    await client.callTool({
      name: "update_user_profile",
      arguments: {
        diet: "nonveg",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
    });
  });

  it("previews, confirms and retrieves an order through MCP", async () => {
    const initialOrders = await prisma.order.count({
      where: { userId },
    });

    // Preview must not place an order.
    const previewResult = await client.callTool({
      name: "preview_order",
      arguments: {},
    });

    const preview = parseResult(previewResult);

    expect(preview.confirmationRequired).toBe(true);
    expect(preview.confirmationToken).toBeTruthy();
    expect(preview.items).toHaveLength(1);
    expect(preview.items[0].dishId).toBe(dishId);

    const token = preview.confirmationToken as string;

    expect(
      await prisma.order.count({ where: { userId } })
    ).toBe(initialOrders);

    const confirmationBefore = await prisma.orderConfirmation.findUnique({
      where: { id: token },
    });

    expect(confirmationBefore).not.toBeNull();
    expect(confirmationBefore?.consumedAt).toBeNull();

    // This explicit test action represents user approval.
    const confirmResult = await client.callTool({
      name: "confirm_order",
      arguments: { confirmationToken: token },
    });

    const confirmation = parseResult(confirmResult);

    expect(confirmation.order.status).toBe("PLACED");
    expect(confirmation.order.items).toHaveLength(1);

    const orderId = confirmation.order.id as string;

    expect(
      await prisma.order.count({ where: { userId } })
    ).toBe(initialOrders + 1);

    const statusResult = await client.callTool({
      name: "get_order_status",
      arguments: { orderId },
    });

    const status = parseResult(statusResult);

    expect(JSON.stringify(status)).toContain(orderId);
    expect(JSON.stringify(status)).toContain("PLACED");

    // A consumed token must never place a second order.
    const duplicateError = await expectMcpError(
      client.callTool({
        name: "confirm_order",
        arguments: { confirmationToken: token },
      })
    );

    expect(duplicateError.length).toBeGreaterThan(0);

    expect(
      await prisma.order.count({ where: { userId } })
    ).toBe(initialOrders + 1);
  });
});

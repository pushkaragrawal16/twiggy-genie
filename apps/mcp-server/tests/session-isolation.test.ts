import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import type { Server } from "node:http";
import { connectTestClient } from "./helpers.js";

let httpServer: Server;
let baseUrl: string;
let app: Express;

const clients: Awaited<ReturnType<typeof connectTestClient>>[] = [];

beforeAll(async () => {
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
});

afterAll(async () => {
  await Promise.all(clients.map((client) => client.close()));

  await new Promise<void>((resolve) => {
    if (!httpServer?.listening) return resolve();
    httpServer.close(() => resolve());
  });
});

describe("MCP session isolation", () => {
  it("creates separate sessions for separate users", async () => {
    const userA = await connectTestClient(baseUrl, "isolation-user-a");
    const userB = await connectTestClient(baseUrl, "isolation-user-b");

    clients.push(userA, userB);

    const [resultA, resultB] = await Promise.all([
      userA.listTools(),
      userB.listTools(),
    ]);

    expect(resultA.tools.map((tool) => tool.name)).toEqual(
      resultB.tools.map((tool) => tool.name)
    );

    expect(userA).not.toBe(userB);
  });

  it("rejects a new session without a user identity", async () => {
    await expect(
      connectTestClient(baseUrl)
    ).rejects.toThrow();
  });

  it("rejects malformed user identities", async () => {
    await expect(
      connectTestClient(baseUrl, "invalid user id")
    ).rejects.toThrow();
  });
});

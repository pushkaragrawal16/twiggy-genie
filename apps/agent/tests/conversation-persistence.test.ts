import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  describe,
  expect,
  it,
  vi
} from "vitest";
import type { Server } from "node:http";
import { createAgentApp } from "../src/server.js";

import { prisma } from "../src/lib/prisma.js";
import { PrismaConversationStore } from "../src/storage/prisma-conversation-store.js";

const store = new PrismaConversationStore();

const createdUserIds: string[] = [];

async function createTestUser() {
  const id = `test_${randomUUID().replace(/-/g, "")}`;

  await prisma.user.create({
    data: {
      id,
      diet: "unspecified",
      allergens: [],
      city: "Bengaluru",
      address: null,
      defaultBudget: 500,
    },
  });

  createdUserIds.push(id);
  return id;
}

describe("PostgreSQL conversation persistence", () => {
  afterEach(async () => {
    for (const userId of createdUserIds.splice(0)) {
      await prisma.conversation.deleteMany({
        where: { userId },
      });

      await prisma.user.delete({
        where: { id: userId },
      });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates and recovers a conversation", async () => {
    const userId = await createTestUser();
    const id = randomUUID();

    await store.create({
      id,
      userId,
      history: [
        {
          role: "user",
          parts: [{ text: "Hello Twiggy" }],
        },
      ],
      accessTokenHash: "test_hash_123",
      expiresAt: new Date(Date.now() + 86400000),
    });

    // A new store instance simulates a fresh storage instance.
    const recovered = await new PrismaConversationStore().findById(id);

    expect(recovered).not.toBeNull();
    expect(recovered?.userId).toBe(userId);
    expect(recovered?.history).toEqual([
      {
        role: "user",
        parts: [{ text: "Hello Twiggy" }],
      },
    ]);
    expect(recovered?.accessTokenHash).toBe("test_hash_123");
  });

  it("persists pending order confirmation state", async () => {
    const userId = await createTestUser();
    const id = randomUUID();
    const previewAt = new Date();

    await store.create({
      id,
      userId,
      history: [],
      accessTokenHash: "test_hash_456",
      expiresAt: new Date(Date.now() + 86400000),
    });

   const leaseToken = randomUUID();

const acquired = await store.acquireLease(id, 0, leaseToken, 5000);
expect(acquired).toBe(true);

const updated = await store.update(id, 0, leaseToken, {
  history: [],
  pendingConfirmationToken: "confirmation-token",
  pendingPreviewAt: previewAt,
  expiresAt: new Date(Date.now() + 86400000),
});

expect(updated).toBe(1);
    const recovered = await store.findById(id);

    expect(recovered?.pendingConfirmationToken).toBe(
      "confirmation-token"
    );

    expect(recovered?.pendingPreviewAt?.getTime()).toBe(
      previewAt.getTime()
    );
  });

  it("persists conversation revocation", async () => {
    const userId = await createTestUser();
    const id = randomUUID();

    await store.create({
      id,
      userId,
      history: [],
      accessTokenHash: "test_hash_789",
      expiresAt: new Date(Date.now() + 86400000),
    });

    await store.revoke(id);

    const recovered = await store.findById(id);

    expect(recovered?.revokedAt).toBeInstanceOf(Date);
  });

  it("persists an expired conversation timestamp", async () => {
    const userId = await createTestUser();
    const id = randomUUID();
    const expiredAt = new Date(Date.now() - 1000);

    await store.create({
      id,
      userId,
      history: [],
      accessTokenHash: "test_hash_expired",
      expiresAt: expiredAt,
    });

    const recovered = await store.findById(id);

    expect(recovered?.expiresAt.getTime()).toBe(
      expiredAt.getTime()
    );
    expect(recovered!.expiresAt.getTime()).toBeLessThan(Date.now());
  });
  
it("recovers a conversation after the agent application restarts", async () => {
  const receivedHistories: unknown[][] = [];

  const firstAgent = vi.fn(async () => ({
    reply: "Conversation created",
    history: [
      {
        role: "user" as const,
        parts: [{ text: "I want vegetarian food" }],
      },
      {
        role: "model" as const,
        parts: [{ text: "I can help you find vegetarian food." }],
      },
    ],
  }));

  const secondAgent = vi.fn(async (
    _userId: string,
    _message: string,
    previousHistory: unknown[],
  ) => {
    receivedHistories.push(previousHistory);

    return {
      reply: "Welcome back! I remember your vegetarian preference.",
      history: previousHistory,
    };
  });

  const provisionUser = async (userId: string) => {
    await prisma.user.create({
      data: {
        id: userId,
        diet: "unspecified",
        allergens: [],
        city: "Bengaluru",
        address: null,
        defaultBudget: 500,
      },
    });

    createdUserIds.push(userId);
  };

  async function startServer(
    agent: typeof firstAgent,
    conversationStore: PrismaConversationStore,
    provision?: typeof provisionUser,
  ) {
    const app = createAgentApp({
      runAgent: agent as never,
      store: conversationStore,
      provisionUser: provision ?? provisionUser,
    });

    const server = app.listen(0);

    await new Promise<void>((resolve) => {
      server.once("listening", resolve);
    });

    const address = server.address();

    if (!address || typeof address === "string") {
      throw new Error("Could not determine server port");
    }

    return {
      server,
      baseUrl: `http://127.0.0.1:${address.port}`,
    };
  }

  async function stopServer(server: Server) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error ? reject(error) : resolve()
      );
    });
  }

  // Start the first application instance.
  const first = await startServer(
    firstAgent,
    new PrismaConversationStore(),
  );

  let conversationId: string;
  let conversationToken: string;

  try {
    const response = await fetch(`${first.baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: "I want vegetarian food",
      }),
    });

    expect(response.status).toBe(200);

    const data = await response.json() as {
      conversationId: string;
      conversationToken: string;
    };

    conversationId = data.conversationId;
    conversationToken = data.conversationToken;
  } finally {
    await stopServer(first.server);
  }

  // Start a fresh application instance with a fresh storage object.
  const second = await startServer(
    secondAgent,
    new PrismaConversationStore(),
  );

  try {
    const response = await fetch(`${second.baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": conversationToken!,
      },
      body: JSON.stringify({
        message: "What food preference did I tell you?",
        conversationId: conversationId!,
      }),
    });

    expect(response.status).toBe(200);

    const data = await response.json() as {
      conversationId: string;
      reply: string;
    };

    expect(data.conversationId).toBe(conversationId);
    expect(data.reply).toContain("vegetarian preference");

    // The second application must receive the original history.
    expect(receivedHistories).toHaveLength(1);
    expect(receivedHistories[0]).toHaveLength(2);

    expect(receivedHistories[0][0]).toMatchObject({
      role: "user",
      parts: [{ text: "I want vegetarian food" }],
    });

    expect(secondAgent).toHaveBeenCalledOnce();
  } finally {
    await stopServer(second.server);
  }
});

});
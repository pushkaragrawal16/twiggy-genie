
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { Server } from "node:http";
import { createAgentApp } from "../src/server.js";
import { InMemoryConversationStore } from "../src/storage/in-memory-conversation-store.js";

describe("conversation ownership security", () => {
  let server: Server;
  let baseUrl: string;
  let runAgent: ReturnType<typeof vi.fn>;
  let provisionUser: ReturnType<typeof vi.fn>;
  let onAgentError: ReturnType<typeof vi.fn>;
  let store: InMemoryConversationStore;
  const previousInternalSecret = process.env.INTERNAL_API_SECRET;

  beforeEach(async () => {
    process.env.INTERNAL_API_SECRET = "agent-server-test-secret";
    runAgent = vi.fn(async () => ({
      reply: "Mock response",
      history: [],
    }));

    provisionUser = vi.fn(async () => {});
    onAgentError = vi.fn();
    store = new InMemoryConversationStore();

    const app = createAgentApp({
      runAgent: runAgent as never,
      provisionUser,
      store,
      onAgentError,
    });

    server = app.listen(0);

    await new Promise<void>((resolve) => {
      server.once("listening", resolve);
    });

    const address = server.address();

    if (!address || typeof address === "string") {
      throw new Error("Could not determine test server port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error ? reject(error) : resolve()
      );
    });
    if (previousInternalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = previousInternalSecret;
  });

  async function createConversation() {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hello Twiggy" }),
    });

    return {
      response,
      data: await response.json() as {
        conversationId: string;
        conversationToken: string;
        reply: string;
      },
    };
  }

  it("creates a conversation and returns an access token", async () => {
    const { response, data } = await createConversation();

    expect(response.status).toBe(200);
    expect(data.conversationId).toBeTruthy();
    expect(data.conversationToken).toBeTruthy();
    expect(data.conversationToken.length).toBeGreaterThan(30);
    expect(data.reply).toBe("Mock response");
    expect(provisionUser).toHaveBeenCalledOnce();
  });

  it("creates an empty persistent conversation for the browser UI", async () => {
    const response = await fetch(`${baseUrl}/api/conversations`, { method: "POST" });
    const data = await response.json() as {
      conversationId: string;
      conversationToken: string;
    };
    const stored = await store.findById(data.conversationId);

    expect(response.status).toBe(201);
    expect(data.conversationToken.length).toBeGreaterThan(30);
    expect(stored?.userId).toMatch(/^user_/);
    expect(provisionUser).toHaveBeenCalledOnce();
  });

  it("protects scenario conversation provisioning with the internal secret", async () => {
    const denied = await fetch(`${baseUrl}/internal/conversations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "evaluation-user" }),
    });
    expect(denied.status).toBe(401);

    const created = await fetch(`${baseUrl}/internal/conversations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-api-secret": "agent-server-test-secret",
      },
      body: JSON.stringify({ userId: "evaluation-user" }),
    });
    const data = await created.json() as { conversationId: string; userId?: string };
    const saved = await store.findById(data.conversationId);
    expect(created.status).toBe(201);
    expect(saved?.userId).toBe("evaluation-user");
    expect(provisionUser).not.toHaveBeenCalled();
  });

  it("returns browser CORS headers only for the configured origin", async () => {
    const allowed = await fetch(`${baseUrl}/health`, {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");

    const denied = await fetch(`${baseUrl}/health`, {
      headers: { Origin: "https://untrusted.example" },
    });
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("allows continuation with the correct token", async () => {
    const { data } = await createConversation();

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": data.conversationToken,
      },
      body: JSON.stringify({
        message: "Show me restaurants",
        conversationId: data.conversationId,
      }),
    });

    expect(response.status).toBe(200);
    expect(runAgent).toHaveBeenCalledTimes(2);
    expect(provisionUser).toHaveBeenCalledOnce();
  });

  it("reports provider failures to internal evaluation hooks without exposing them to chat clients", async () => {
    const { data } = await createConversation();
    const providerError = Object.assign(new Error("provider quota details"), { status: 429 });
    runAgent.mockRejectedValueOnce(providerError);

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": data.conversationToken,
      },
      body: JSON.stringify({ conversationId: data.conversationId, message: "Continue" }),
    });
    const body = await response.json() as { error: string };

    expect(response.status).toBe(429);
    expect(body.error).toBe("The AI service is currently rate-limited. Please retry shortly.");
    
    expect(onAgentError).toHaveBeenCalledWith(providerError);
  });

  it("rejects access without a token", async () => {
    const { data } = await createConversation();

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Access this conversation",
        conversationId: data.conversationId,
      }),
    });

    expect(response.status).toBe(401);
    expect(runAgent).toHaveBeenCalledOnce();
  });

  it("rejects access with an incorrect token", async () => {
    const { data } = await createConversation();

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": "incorrect-token",
      },
      body: JSON.stringify({
        message: "Access this conversation",
        conversationId: data.conversationId,
      }),
    });

    expect(response.status).toBe(401);
    expect(runAgent).toHaveBeenCalledOnce();
  });

  it("rejects unknown conversation IDs", async () => {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": "some-token",
      },
      body: JSON.stringify({
        message: "Hello",
        conversationId: "123e4567-e89b-42d3-a456-426614174000",
      }),
    });

    expect(response.status).toBe(404);
    expect(runAgent).not.toHaveBeenCalled();
  });

  it("rejects revocation without a token", async () => {
    const { data } = await createConversation();

    const response = await fetch(
      `${baseUrl}/api/conversations/${data.conversationId}/revoke`,
      { method: "POST" }
    );

    expect(response.status).toBe(401);
  });

  it("rejects revocation with an incorrect token", async () => {
    const { data } = await createConversation();

    const response = await fetch(
      `${baseUrl}/api/conversations/${data.conversationId}/revoke`,
      {
        method: "POST",
        headers: {
          "x-conversation-token": "incorrect-token",
        },
      }
    );

    expect(response.status).toBe(401);
  });

  it("revokes a conversation using its valid token", async () => {
    const { data } = await createConversation();

    const response = await fetch(
      `${baseUrl}/api/conversations/${data.conversationId}/revoke`,
      {
        method: "POST",
        headers: {
          "x-conversation-token": data.conversationToken,
        },
      }
    );

    expect(response.status).toBe(200);

    const subsequentRequest = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": data.conversationToken,
      },
      body: JSON.stringify({
        message: "Continue my conversation",
        conversationId: data.conversationId,
      }),
    });

    expect(subsequentRequest.status).toBe(410);
  });
  
it("blocks revocation while a chat request is processing", async () => {
  const { data } = await createConversation();

  let signalStarted!: () => void;
  let finishAgent!: (value: {
    reply: string;
    history: never[];
  }) => void;

  const agentStarted = new Promise<void>((resolve) => {
    signalStarted = resolve;
  });

  runAgent.mockImplementationOnce(() => {
    signalStarted();

    return new Promise((resolve) => {
      finishAgent = resolve;
    });
  });

  // Start a continuation request but deliberately hold the agent.
  const chatRequest = fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-conversation-token": data.conversationToken,
    },
    body: JSON.stringify({
      message: "Show me restaurants",
      conversationId: data.conversationId,
    }),
  });

  // Wait until the request has acquired its lease and entered the agent.
  await agentStarted;

  // Revocation must fail while the lease is active.
  const blockedRevocation = await fetch(
    `${baseUrl}/api/conversations/${data.conversationId}/revoke`,
    {
      method: "POST",
      headers: {
        "x-conversation-token": data.conversationToken,
      },
    },
  );

  expect(blockedRevocation.status).toBe(409);

  // Let the agent finish and release its lease.
  finishAgent({
    reply: "Restaurants loaded",
    history: [],
  });

  const chatResponse = await chatRequest;
  expect(chatResponse.status).toBe(200);

  // Revocation should now succeed.
  const successfulRevocation = await fetch(
    `${baseUrl}/api/conversations/${data.conversationId}/revoke`,
    {
      method: "POST",
      headers: {
        "x-conversation-token": data.conversationToken,
      },
    },
  );

  expect(successfulRevocation.status).toBe(200);

  // Further requests must be rejected.
  const subsequentRequest = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-conversation-token": data.conversationToken,
    },
    body: JSON.stringify({
      message: "Continue my conversation",
      conversationId: data.conversationId,
    }),
  });

  expect(subsequentRequest.status).toBe(410);
});


  it("rejects revocation of an unknown conversation", async () => {
    const response = await fetch(
      `${baseUrl}/api/conversations/123e4567-e89b-42d3-a456-426614174000/revoke`,
      {
        method: "POST",
        headers: {
          "x-conversation-token": "some-token",
        },
      }
    );

    expect(response.status).toBe(404);
  });

  it("rejects an expired conversation with a valid token", async () => {
    const { data } = await createConversation();

    const existing = await store.findById(data.conversationId);
    expect(existing).not.toBeNull();

   const leaseToken = "expiry-test-lease";

const acquired = await store.acquireLease(
  data.conversationId,
  existing!.version,
  leaseToken,
  5000
);

expect(acquired).toBe(true);

const updated = await store.update(
  data.conversationId,
  existing!.version,
  leaseToken,
  {
    history: existing!.history,
    pendingConfirmationToken: existing!.pendingConfirmationToken,
    pendingPreviewAt: existing!.pendingPreviewAt,
    expiresAt: new Date(Date.now() - 1000),
  }
);

expect(updated).toBe(1);

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-conversation-token": data.conversationToken,
      },
      body: JSON.stringify({
        message: "Continue my conversation",
        conversationId: data.conversationId,
      }),
    });

    expect(response.status).toBe(410);
    expect(runAgent).toHaveBeenCalledOnce();
  });

  it("does not reveal expiry status without authentication", async () => {
    const { data } = await createConversation();

   const existing = await store.findById(data.conversationId);
expect(existing).not.toBeNull();

const leaseToken = "expiry-test-lease";

const acquired = await store.acquireLease(
  data.conversationId,
  existing!.version,
  leaseToken,
  5000
);

expect(acquired).toBe(true);

const updated = await store.update(
  data.conversationId,
  existing!.version,
  leaseToken,
  {
    history: existing!.history,
    pendingConfirmationToken: existing!.pendingConfirmationToken,
    pendingPreviewAt: existing!.pendingPreviewAt,
    expiresAt: new Date(Date.now() - 1000),
  }
);

expect(updated).toBe(1);

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: "Continue my conversation",
        conversationId: data.conversationId,
      }),
    });

    expect(response.status).toBe(401);
  });
});

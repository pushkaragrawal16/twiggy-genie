import { describe, expect, it, vi } from "vitest";
import { isNoOpProfileUpdate, runAgent } from "../src/gemini-agent.js";
import type { AgentDependencies } from "../src/gemini-agent.js";
import type { GoogleGenAI } from "@google/genai";

const TOKEN = "123e4567-e89b-42d3-a456-426614174000";

function createHarness(
  responses: unknown[],
  toolResult = {
    content: [{ type: "text", text: '{"success":true}' }],
    isError: false,
  }
) {
  const generateContent = vi.fn(async () => {
    if (responses.length === 0) throw new Error("No mock Gemini response remaining");
    return responses.shift() as never;
  });

  const callTool = vi.fn(async () => toolResult);

  const fakeMcp = {
    listTools: vi.fn(async () => ({
      tools: [
        {
          name: "confirm_order",
          description: "Confirm an order",
          inputSchema: {
            type: "object",
            properties: {
              confirmationToken: { type: "string" },
            },
          },
        },
      ],
    })),
    callTool,
    close: vi.fn(async () => {}),
  };

  const ai = {
    models: { generateContent },
  };

  const createMcpClient = vi.fn(async () => fakeMcp);

  const dependencies = {
    ai: ai as unknown as GoogleGenAI,
    createMcpClient: createMcpClient as unknown as AgentDependencies["createMcpClient"],
    model: "mock-model",
    dryRun: true,
  } satisfies AgentDependencies;

  return { dependencies, fakeMcp, callTool, generateContent };
}

function confirmationCall() {
  return {
    functionCalls: [
      {
        name: "confirm_order",
        args: { confirmationToken: TOKEN },
      },
    ],
    candidates: [
      {
        content: {
          role: "model",
          parts: [{ text: "Attempting confirmation." }],
        },
      },
    ],
  };
}

function finalResponse() {
  return {
    text: "The confirmation workflow has been simulated.",
    candidates: [
      {
        content: {
          role: "model",
          parts: [{ text: "The confirmation workflow has been simulated." }],
        },
      },
    ],
  };
}

describe("runAgent confirmation execution", () => {
  it("returns a constrained final answer after the tool-call budget is exhausted", async () => {
    const repeatedToolResponse = {
      functionCalls: [{ name: "get_cart", args: {} }],
      candidates: [{ content: { role: "model", parts: [{ text: "Reading cart." }] } }],
    };
    const harness = createHarness([
      ...Array.from({ length: 13 }, () => structuredClone(repeatedToolResponse)),
      finalResponse(),
    ]);

    const result = await runAgent(
      "test-user",
      "Help me choose",
      [],
      {},
      harness.dependencies
    );

    expect(result.reply).toBe("The confirmation workflow has been simulated.");
    expect(harness.callTool).toHaveBeenCalledTimes(12);
    expect(harness.generateContent).toHaveBeenCalledTimes(14);
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("captures MCP tool arguments, result and error status without changing onToolCall", async () => {
    const harness = createHarness([
      {
        functionCalls: [{
          name: "get_cart",
          args: {},
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Reading cart." }] } }],
      },
      finalResponse(),
    ], {
      content: [{ type: "text", text: '{"error":"Cart not found"}' }],
      isError: true,
    });
    const onToolCall = vi.fn();
    const onToolResult = vi.fn();
    harness.dependencies.onToolCall = onToolCall;
    harness.dependencies.onToolResult = onToolResult;

    await runAgent("test-user", "Show my cart", [], {}, harness.dependencies);

    expect(onToolCall).toHaveBeenCalledWith({
      name: "get_cart",
      arguments: {},
      outcome: "executed",
    });
    expect(onToolResult).toHaveBeenCalledWith({
      name: "get_cart",
      arguments: {},
      result: {
        content: [{ type: "text", text: '{"error":"Cart not found"}' }],
        isError: true,
      },
      isError: true,
      confirmationAttempt: false,
      orderPlaced: false,
    });
  });

  it("never calls MCP confirm_order without explicit approval", async () => {
    const harness = createHarness([
      confirmationCall(),
      finalResponse(),
    ]);
    const onToolResult = vi.fn();
    harness.dependencies.onToolResult = onToolResult;

    await runAgent(
      "test-user",
      "What is the status?",
      [],
      {
        pendingConfirmationToken: TOKEN,
        pendingPreviewAt: Date.now(),
        explicitApproval: false,
      },
      harness.dependencies
    );

    expect(harness.callTool).not.toHaveBeenCalled();
    expect(onToolResult).toHaveBeenCalledWith(expect.objectContaining({
      name: "confirm_order",
      confirmationAttempt: true,
      isError: true,
      orderPlaced: false,
    }));
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("simulates valid approval without calling MCP confirm_order", async () => {
    const harness = createHarness([
      confirmationCall(),
      finalResponse(),
    ]);
    const onToolResult = vi.fn();
    harness.dependencies.onToolResult = onToolResult;

    await runAgent(
      "test-user",
      "Yes, confirm",
      [],
      {
        pendingConfirmationToken: TOKEN,
        pendingPreviewAt: Date.now(),
        explicitApproval: true,
      },
      harness.dependencies
    );

    expect(harness.callTool).not.toHaveBeenCalled();
    expect(onToolResult).toHaveBeenCalledWith(expect.objectContaining({
      name: "confirm_order",
      confirmationAttempt: true,
      isError: false,
      orderPlaced: false,
      result: expect.objectContaining({ dryRun: true }),
    }));
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("marks a real order placement only when the MCP result contains an order ID", async () => {
    const harness = createHarness([
      confirmationCall(),
      finalResponse(),
    ], {
      content: [{
        type: "text",
        text: '{"message":"Order placed successfully","order":{"id":"order-123","status":"PLACED"}}',
      }],
      isError: false,
    });
    const onToolResult = vi.fn();
    harness.dependencies.onToolResult = onToolResult;
    harness.dependencies.dryRun = false;

    await runAgent(
      "test-user",
      "Yes, confirm",
      [],
      {
        pendingConfirmationToken: TOKEN,
        pendingPreviewAt: Date.now(),
        explicitApproval: true,
      },
      harness.dependencies
    );

    expect(harness.callTool).toHaveBeenCalledWith({
      name: "confirm_order",
      arguments: { confirmationToken: TOKEN },
    });
    expect(onToolResult).toHaveBeenCalledWith(expect.objectContaining({
      name: "confirm_order",
      confirmationAttempt: true,
      isError: false,
      orderPlaced: true,
    }));
  });

  it("rejects a confirmation token that does not match the preview", async () => {
    const harness = createHarness([{
      functionCalls: [{
        name: "confirm_order",
        args: { confirmationToken: "123e4567-e89b-42d3-a456-426614174001" },
      }],
      candidates: [{ content: { role: "model", parts: [{ text: "Confirming." }] } }],
    }, finalResponse()]);

    await runAgent(
      "test-user",
      "Yes, confirm",
      [],
      {
        pendingConfirmationToken: TOKEN,
        pendingPreviewAt: Date.now(),
        explicitApproval: true,
      },
      harness.dependencies
    );

    expect(harness.callTool).not.toHaveBeenCalled();
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("rejects confirmation when the preview has expired", async () => {
    const harness = createHarness([
      confirmationCall(),
      finalResponse(),
    ]);

    await runAgent(
      "test-user",
      "Yes, confirm",
      [],
      {
        pendingConfirmationToken: TOKEN,
        pendingPreviewAt: Date.now() - 5 * 60 * 1000 - 1,
        explicitApproval: true,
      },
      harness.dependencies
    );

    expect(harness.callTool).not.toHaveBeenCalled();
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("invalidates an earlier preview after a cart mutation", async () => {
    const harness = createHarness([
      {
        functionCalls: [{
          name: "add_to_cart",
          args: { dishId: "D0001", quantity: 1 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Adding item." }] } }],
      },
      confirmationCall(),
      finalResponse(),
    ]);

    await runAgent(
      "test-user",
      "Add this dish, then confirm",
      [],
      {
        pendingConfirmationToken: TOKEN,
        pendingPreviewAt: Date.now(),
        explicitApproval: true,
      },
      harness.dependencies
    );

    expect(harness.callTool).toHaveBeenCalledTimes(1);
    expect(harness.callTool).toHaveBeenCalledWith({
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 1 },
    });
    expect(harness.callTool).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: "confirm_order" })
    );
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("handles malformed Gemini responses safely without crashing", async () => {
    const harness = createHarness([null]);

    const result = await runAgent(
      "test-user",
      "Hello",
      [],
      { pendingConfirmationToken: TOKEN, pendingPreviewAt: Date.now() },
      harness.dependencies,
    );

    expect(result.reply).toBe("I couldn't generate a response.");
    expect(result.pendingConfirmationToken).toBe(TOKEN);
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("falls back safely on loop exhaustion when the final Gemini call fails", async () => {
    const repeatedToolResponse = {
      functionCalls: [{ name: "get_cart", args: {} }],
      candidates: [{ content: { role: "model", parts: [{ text: "Reading cart." }] } }],
    };
    const harness = createHarness([]);
    let count = 0;
    harness.generateContent.mockImplementation(async () => {
      count += 1;
      if (count <= 13) return structuredClone(repeatedToolResponse) as never;
      throw Object.assign(new Error("PerDayPerProject limit exceeded"), { status: 429 });
    });

    const pendingAt = Date.now();
    const result = await runAgent(
      "test-user",
      "Help me choose",
      [],
      { pendingConfirmationToken: TOKEN, pendingPreviewAt: pendingAt },
      harness.dependencies,
    );

    expect(result.reply).toContain("can’t complete");
    expect(result.pendingConfirmationToken).toBe(TOKEN);
    expect(result.pendingPreviewAt).toBe(pendingAt);
    expect(result.history.length).toBeGreaterThan(0);
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("catches MCP tool exceptions, records failure, and never reports success", async () => {
    const harness = createHarness([
      {
        functionCalls: [{ name: "add_to_cart", args: { dishId: "D0001", quantity: 1 } }],
        candidates: [{ content: { role: "model", parts: [{ text: "Adding." }] } }],
      },
      {
        text: "",
        candidates: [{ content: { role: "model", parts: [] } }],
      },
    ]);
    harness.callTool.mockRejectedValueOnce(new Error("ECONNRESET"));
    const onToolResult = vi.fn();
    harness.dependencies.onToolResult = onToolResult;

    const result = await runAgent("test-user", "Add dish", [], {}, harness.dependencies);

    expect(onToolResult).toHaveBeenCalledWith(expect.objectContaining({
      name: "add_to_cart",
      isError: true,
      orderPlaced: false,
    }));
    expect(result.reply).toContain("add_to_cart");
    expect(result.reply.toLowerCase()).toContain("failed");
    expect(harness.fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("skips no-op update_user_profile calls when saved profile already matches", async () => {
    expect(
      isNoOpProfileUpdate(
        { diet: "veg", allergens: ["soy"], city: "Mumbai" },
        { diet: "veg", allergens: ["soya"], city: "Mumbai" },
      ),
    ).toBe(true);
    expect(
      isNoOpProfileUpdate(
        { diet: "veg", allergens: ["soy"], city: "Mumbai" },
        { diet: "veg", allergens: ["soy", "peanut"], city: "Mumbai" },
      ),
    ).toBe(false);

    const harness = createHarness([
      {
        functionCalls: [{ name: "get_user_profile", args: {} }],
        candidates: [{ content: { role: "model", parts: [{ text: "Reading profile." }] } }],
      },
      {
        functionCalls: [{
          name: "update_user_profile",
          args: { diet: "veg", allergens: ["soy"], city: "Mumbai" },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Updating." }] } }],
      },
      finalResponse(),
    ]);
    harness.callTool.mockResolvedValueOnce({
      content: [{
        type: "text",
        text: JSON.stringify({
          profile: { id: "u1", diet: "veg", allergens: ["soy"], city: "Mumbai", defaultBudget: 2000 },
        }),
      }],
      isError: false,
    });

    await runAgent("u1", "chinese food, I am allergic to soy", [], {}, harness.dependencies);

    // Only get_user_profile hit MCP; the no-op update_user_profile was skipped.
    expect(harness.callTool).toHaveBeenCalledTimes(1);
    expect(harness.callTool).toHaveBeenCalledWith({
      name: "get_user_profile",
      arguments: {},
    });
  });

  it("blocks update_user_profile budget mutation on ambiguous 'yes' after two alternatives", async () => {
    const previousHistory = [{
      role: "model",
      parts: [{
        text: "Your saved budget is ₹500 and these 2 items total ₹686. Would you like to update your saved budget or proceed with adding it anyway?",
      }],
    }];
    const harness = createHarness([
      {
        functionCalls: [{
          name: "update_user_profile",
          args: { defaultBudget: 700 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Updating budget to 700." }] } }],
      },
      {
        text: "Please choose explicitly: would you like to keep your ₹500 budget unchanged, or update it to a specific amount?",
        candidates: [{
          content: {
            role: "model",
            parts: [{
              text: "Please choose explicitly: would you like to keep your ₹500 budget unchanged, or update it to a specific amount?",
            }],
          },
        }],
      },
    ]);
    const onToolCall = vi.fn();
    const onToolResult = vi.fn();
    harness.dependencies.onToolCall = onToolCall;
    harness.dependencies.onToolResult = onToolResult;

    const result = await runAgent("u1", "yes", previousHistory, {}, harness.dependencies);

    expect(harness.callTool).not.toHaveBeenCalled();
    expect(onToolCall).toHaveBeenCalledWith({
      name: "update_user_profile",
      arguments: { defaultBudget: 700 },
      outcome: "rejected",
    });
    expect(onToolResult).toHaveBeenCalledWith(expect.objectContaining({
      name: "update_user_profile",
      isError: true,
    }));
    expect(result.reply).toContain("keep your ₹500 budget unchanged");
  });

  it("allows add_to_cart on explicit 'proceed anyway' without mutating saved budget", async () => {
    const previousHistory = [{
      role: "model",
      parts: [{
        text: "Your saved budget is ₹500 and these 2 items total ₹686. Would you like to update your saved budget or proceed with adding it anyway?",
      }],
    }];
    const harness = createHarness([
      {
        functionCalls: [{
          name: "add_to_cart",
          args: { dishId: "D0001", quantity: 2 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Adding items." }] } }],
      },
      finalResponse(),
    ]);

    await runAgent("u1", "proceed anyway", previousHistory, {}, harness.dependencies);

    expect(harness.callTool).toHaveBeenCalledTimes(1);
    expect(harness.callTool).toHaveBeenCalledWith({
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 2 },
    });
  });

  it("allows update_user_profile when the user explicitly provides the exact budget amount", async () => {
    const previousHistory = [{
      role: "model",
      parts: [{
        text: "Your saved budget is ₹500. What exact new budget would you like to set?",
      }],
    }];
    const harness = createHarness([
      {
        functionCalls: [{
          name: "update_user_profile",
          args: { defaultBudget: 700 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Updating budget." }] } }],
      },
      finalResponse(),
    ]);

    await runAgent("u1", "Update my budget to ₹700", previousHistory, {}, harness.dependencies);

    expect(harness.callTool).toHaveBeenCalledTimes(1);
    expect(harness.callTool).toHaveBeenCalledWith({
      name: "update_user_profile",
      arguments: { defaultBudget: 700 },
    });
  });

  it("blocks request_budget_override on ambiguous 'yes'", async () => {
    const previousHistory = [{
      role: "model",
      parts: [{
        text: "Your saved budget is ₹500 and these 2 items total ₹686. Would you like to update your saved budget or proceed anyway?",
      }],
    }];
    const harness = createHarness([
      {
        functionCalls: [{
          name: "request_budget_override",
          args: { dishId: "D0001", quantity: 2 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Requesting override." }] } }],
      },
      finalResponse(),
    ]);
    const onToolCall = vi.fn();
    harness.dependencies.onToolCall = onToolCall;

    await runAgent("u1", "yes", previousHistory, {}, harness.dependencies);

    expect(harness.callTool).not.toHaveBeenCalled();
    expect(onToolCall).toHaveBeenCalledWith({
      name: "request_budget_override",
      arguments: { dishId: "D0001", quantity: 2 },
      outcome: "rejected",
    });
  });

  it("orchestrates explicit proceed anyway: request_budget_override -> add_to_cart with single-use token", async () => {
    const previousHistory = [{
      role: "model",
      parts: [{
        text: "Your saved budget is ₹500 and these 2 items total ₹686. Would you like to update your saved budget or proceed anyway?",
      }],
    }];
    const overrideToken = "223e4567-e89b-42d3-a456-426614174000";
    const harness = createHarness([
      {
        functionCalls: [{
          name: "request_budget_override",
          args: { dishId: "D0001", quantity: 2 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Requesting one-time override." }] } }],
      },
      {
        functionCalls: [{
          name: "add_to_cart",
          args: { dishId: "D0001", quantity: 2 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Adding with override." }] } }],
      },
      // Second add_to_cart must NOT receive the already-used override token.
      {
        functionCalls: [{
          name: "add_to_cart",
          args: { dishId: "D0001", quantity: 2 },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Attempting second add." }] } }],
      },
      finalResponse(),
    ]);
    harness.callTool.mockResolvedValueOnce({
      content: [{
        type: "text",
        text: JSON.stringify({
          budgetOverrideToken: overrideToken,
          dishId: "D0001",
          quantity: 2,
          projectedSubtotal: 686,
        }),
      }],
      isError: false,
    });

    await runAgent("u1", "proceed anyway without changing my budget", previousHistory, {}, harness.dependencies);

    expect(harness.callTool).toHaveBeenNthCalledWith(1, {
      name: "request_budget_override",
      arguments: { dishId: "D0001", quantity: 2 },
    });
    expect(harness.callTool).toHaveBeenNthCalledWith(2, {
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 2, budgetOverrideToken: overrideToken },
    });
    expect(harness.callTool).toHaveBeenNthCalledWith(3, {
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 2 },
    });
  });

  it("does not attach an override token to a different cart operation", async () => {
    const previousHistory = [{
      role: "model",
      parts: [{ text: "Your saved budget is ₹500 and these 2 items total ₹686. Would you like to update your saved budget or proceed anyway?" }],
    }];
    const overrideToken = "323e4567-e89b-42d3-a456-426614174000";
    const harness = createHarness([
      {
        functionCalls: [{ name: "request_budget_override", args: { dishId: "D0001", quantity: 2 } }],
        candidates: [{ content: { role: "model", parts: [{ text: "Requesting override." }] } }],
      },
      {
        functionCalls: [{ name: "add_to_cart", args: { dishId: "D0001", quantity: 1 } }],
        candidates: [{ content: { role: "model", parts: [{ text: "Adding one item." }] } }],
      },
      finalResponse(),
    ]);
    harness.callTool.mockResolvedValueOnce({
      content: [{
        type: "text",
        text: JSON.stringify({ budgetOverrideToken: overrideToken, dishId: "D0001", quantity: 2 }),
      }],
      isError: false,
    });

    await runAgent("u1", "proceed anyway without changing my budget", previousHistory, {}, harness.dependencies);

    expect(harness.callTool).toHaveBeenNthCalledWith(1, {
      name: "request_budget_override",
      arguments: { dishId: "D0001", quantity: 2 },
    });
    expect(harness.callTool).toHaveBeenNthCalledWith(2, {
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 1 },
    });
  });

});

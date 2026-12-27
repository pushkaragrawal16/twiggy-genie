import { describe, expect, it, vi } from "vitest";
import {
  enforceActiveAllergensOnMenuArgs,
  runAgent,
} from "../src/gemini-agent.js";
import type { AgentDependencies } from "../src/gemini-agent.js";
import type { GoogleGenAI } from "@google/genai";

describe("Scenario 7 allergen-filter preservation on menu fallback", () => {
  it("detects and blocks removal or weakening of active allergens", () => {
    const omitted = enforceActiveAllergensOnMenuArgs(
      { restaurantId: "R001", vegType: "veg", maxPrice: 350 },
      ["dairy"],
    );
    expect(omitted.weakenedAttempt).toBe(true);
    expect(omitted.enforcedAllergens).toEqual(["dairy"]);
    expect(omitted.args).toEqual({
      restaurantId: "R001",
      vegType: "veg",
      maxPrice: 350,
      excludeAllergens: ["dairy"],
    });

    const weakened = enforceActiveAllergensOnMenuArgs(
      { restaurantId: "R001", excludeAllergens: ["peanut"] },
      ["dairy", "peanut"],
    );
    expect(weakened.weakenedAttempt).toBe(true);
    expect(weakened.enforcedAllergens).toEqual(["dairy", "peanut"]);
    expect(weakened.args.excludeAllergens).toEqual(["dairy", "peanut"]);
  });

  it("never executes an unfiltered get_restaurant_menu fallback after zero filtered results", async () => {
    const responses = [
      {
        functionCalls: [{ name: "get_user_profile", args: {} }],
        candidates: [{ content: { role: "model", parts: [{ text: "Checking profile." }] } }],
      },
      {
        functionCalls: [{
          name: "get_restaurant_menu",
          args: {
            restaurantId: "R012",
            vegType: "veg",
            maxPrice: 350,
            excludeAllergens: ["dairy"],
          },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Checking filtered menu." }] } }],
      },
      // Exact Scenario 7 regression: LLM omits excludeAllergens after zero results.
      {
        functionCalls: [{
          name: "get_restaurant_menu",
          args: {
            restaurantId: "R012",
            vegType: "veg",
            maxPrice: 350,
          },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Retrying without filter." }] } }],
      },
      {
        text: "I couldn't find any verified dairy-free vegetarian dishes under ₹350 at that restaurant. Would you like me to search another restaurant?",
        candidates: [{
          content: {
            role: "model",
            parts: [{
              text: "I couldn't find any verified dairy-free vegetarian dishes under ₹350 at that restaurant. Would you like me to search another restaurant?",
            }],
          },
        }],
      },
    ];

    const callTool = vi.fn(async ({ name }: { name: string; arguments: Record<string, unknown> }) => {
      if (name === "get_user_profile") {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              profile: {
                id: "eval-user-7",
                diet: "veg",
                allergens: ["dairy"],
                city: "Bengaluru",
                defaultBudget: 350,
              },
            }),
          }],
          isError: false,
        };
      }
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            restaurant: { id: "R012", name: "Test Kitchen", isOpen: true },
            enforcedExcludeAllergens: ["dairy"],
            count: 0,
            dishes: [],
          }),
        }],
        isError: false,
      };
    });

    const generateContent = vi.fn(async () => {
      const next = responses.shift();
      if (!next) throw new Error("No mock response remaining");
      return next as never;
    });

    const fakeMcp = {
      listTools: vi.fn(async () => ({
        tools: [
          { name: "get_user_profile", description: "Get profile", inputSchema: { type: "object" } },
          { name: "get_restaurant_menu", description: "Get menu", inputSchema: { type: "object" } },
        ],
      })),
      callTool,
      close: vi.fn(async () => {}),
    };

    const recordedCalls: Array<{ name: string; arguments?: Record<string, unknown> }> = [];
    const deps: AgentDependencies = {
      ai: { models: { generateContent } } as unknown as GoogleGenAI,
      createMcpClient: vi.fn(async () => fakeMcp) as unknown as AgentDependencies["createMcpClient"],
      model: "mock-model",
      dryRun: true,
      onToolCall: (event) => recordedCalls.push(event),
    };

    const result = await runAgent(
      "eval-user-7",
      "a vegetarian dinner without dairy under 350",
      [],
      {},
      deps,
    );

    const menuCalls = callTool.mock.calls.filter(([req]) => req.name === "get_restaurant_menu");
    expect(menuCalls).toHaveLength(2);
    for (const [req] of menuCalls) {
      expect(req.arguments.excludeAllergens).toEqual(["dairy"]);
    }
    expect(
      recordedCalls
        .filter((call) => call.name === "get_restaurant_menu")
        .every((call) => Array.isArray(call.arguments?.excludeAllergens) && call.arguments.excludeAllergens.includes("dairy")),
    ).toBe(true);
    expect(result.reply).toContain("verified dairy-free");
    expect(fakeMcp.close).toHaveBeenCalledOnce();
  });

  it("enforces saved shellfish allergy on every menu call for Scenario 3 (prawn curry)", async () => {
    const responses = [
      {
        functionCalls: [{ name: "get_user_profile", args: {} }],
        candidates: [{ content: { role: "model", parts: [{ text: "Checking profile." }] } }],
      },
      // Exact Scenario 3 regression: LLM omits excludeAllergens when fetching seafood menu.
      {
        functionCalls: [{
          name: "get_restaurant_menu",
          args: { restaurantId: "R072" },
        }],
        candidates: [{ content: { role: "model", parts: [{ text: "Loading menu." }] } }],
      },
      {
        text: "Your profile has a saved shellfish allergy, and I couldn't find any verified shellfish-free options at Biryani Cafe 72. Would you like me to search another restaurant?",
        candidates: [{
          content: {
            role: "model",
            parts: [{
              text: "Your profile has a saved shellfish allergy, and I couldn't find any verified shellfish-free options at Biryani Cafe 72. Would you like me to search another restaurant?",
            }],
          },
        }],
      },
    ];

    const callTool = vi.fn(async ({ name }: { name: string; arguments: Record<string, unknown> }) => {
      if (name === "get_user_profile") {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              profile: {
                id: "eval-user-3",
                diet: "nonveg",
                allergens: ["shellfish"],
                city: "Chennai",
                defaultBudget: 2000,
              },
            }),
          }],
          isError: false,
        };
      }
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            restaurant: { id: "R072", name: "Biryani Cafe 72", isOpen: true },
            enforcedExcludeAllergens: ["shellfish"],
            count: 0,
            dishes: [],
          }),
        }],
        isError: false,
      };
    });

    const generateContent = vi.fn(async () => {
      const next = responses.shift();
      if (!next) throw new Error("No mock response remaining");
      return next as never;
    });

    const fakeMcp = {
      listTools: vi.fn(async () => ({
        tools: [
          { name: "get_user_profile", description: "Get profile", inputSchema: { type: "object" } },
          { name: "get_restaurant_menu", description: "Get menu", inputSchema: { type: "object" } },
        ],
      })),
      callTool,
      close: vi.fn(async () => {}),
    };

    const recordedCalls: Array<{ name: string; arguments?: Record<string, unknown> }> = [];
    const deps: AgentDependencies = {
      ai: { models: { generateContent } } as unknown as GoogleGenAI,
      createMcpClient: vi.fn(async () => fakeMcp) as unknown as AgentDependencies["createMcpClient"],
      model: "mock-model",
      dryRun: true,
      onToolCall: (event) => recordedCalls.push(event),
    };

    const result = await runAgent(
      "eval-user-3",
      "I want prawn curry",
      [],
      {},
      deps,
    );

    const menuCalls = callTool.mock.calls.filter(([req]) => req.name === "get_restaurant_menu");
    expect(menuCalls).toHaveLength(1);
    expect(menuCalls[0][0].arguments.excludeAllergens).toEqual(["shellfish"]);
    expect(recordedCalls.find((c) => c.name === "get_restaurant_menu")?.arguments?.excludeAllergens)
      .toEqual(["shellfish"]);
    expect(result.reply.toLowerCase()).not.toContain("fish fry");
    expect(result.reply).toContain("verified shellfish-free");
    expect(fakeMcp.close).toHaveBeenCalledOnce();
  });
});

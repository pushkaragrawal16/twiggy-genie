
import "dotenv/config";

import express from "express";
import type { Request, Response } from "express";
import {
  randomUUID,
  randomBytes,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { z } from "zod";
import type { Content } from "@google/genai";

import { runAgent } from "./gemini-agent.js";
import type { AgentDependencies } from "./gemini-agent.js";
import { PrismaConversationStore } from "./storage/prisma-conversation-store.js";

import type {
  ConversationRecord,
  ConversationStore,
} from "./storage/conversation-store.js";
const LEASE_DURATION_MS = 120_000;
const LEASE_RENEW_INTERVAL_MS = 30_000;
const CONVERSATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PREVIEW_TTL_MS = 5 * 60 * 1000;

type ServerDependencies = {
  runAgent?: typeof runAgent;
  provisionUser?: (userId: string) => Promise<void>;
  store?: ConversationStore;
  agentDependencies?: AgentDependencies;
  onAgentError?: (error: unknown) => void;
};

const chatSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  conversationId: z.string().uuid().optional(),
});

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function tokenMatches(
  token: string,
  expectedHash: string
): boolean {
  const actualHash = Buffer.from(hashToken(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");

  if (actualHash.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(actualHash, expected);
}

function isExplicitApproval(message: string): boolean {
  return /^(yes|yes, confirm|confirm|confirm order|place order|proceed with order|i approve)[.!]?$/i.test(
    message.trim()
  );
}

function isCancellation(message: string): boolean {
  return /^(cancel|cancel order|never mind|nevermind)[.!]?$/i.test(
    message.trim()
  );
}

function isPreviewExpired(
  pendingPreviewAt: Date | null,
  now = Date.now()
): boolean {
  return (
    pendingPreviewAt === null ||
    now - pendingPreviewAt.getTime() > PREVIEW_TTL_MS
  );
}

export function createAgentApp(
  dependencies: ServerDependencies = {}
) {
  const app = express();

  const allowedOrigins = new Set(
    (process.env.CORS_ORIGIN ?? "http://localhost:5173")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );

  app.use((req, res, next) => {
    const origin = req.header("origin");
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-conversation-token");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  const executeAgent = dependencies.runAgent ?? runAgent;

  const store =
    dependencies.store ?? new PrismaConversationStore();

  const provisionUser =
    dependencies.provisionUser ??
    (async (userId: string) => {
      const secret = process.env.INTERNAL_API_SECRET;

      if (!secret) {
        throw new Error("INTERNAL_API_SECRET is missing from .env");
      }

      const apiBaseUrl =
        process.env.COMMERCE_API_URL ?? "http://localhost:5000";

      const response = await fetch(`${apiBaseUrl}/internal/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-api-secret": secret,
        },
        body: JSON.stringify({ id: userId }),
      });

      if (!response.ok) {
        throw new Error(
          `User provisioning failed: ${await response.text()}`
        );
      }
    });

  async function findAuthorizedConversation(
    req: Request,
    res: Response,
  ): Promise<ConversationRecord | undefined> {
    const parsedId = z.string().uuid().safeParse(req.params.id);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid conversation ID." });
      return undefined;
    }

    const conversation = await store.findById(parsedId.data);
    if (!conversation) {
      res.status(404).json({ error: "Conversation not found." });
      return undefined;
    }

    const token = req.header("x-conversation-token");
    if (!token || !tokenMatches(token, conversation.accessTokenHash)) {
      res.status(401).json({ error: "Invalid conversation access token." });
      return undefined;
    }

    if (
      conversation.revokedAt !== null ||
      conversation.expiresAt.getTime() <= Date.now()
    ) {
      res.status(410).json({ error: "Conversation has expired or been revoked." });
      return undefined;
    }

    return conversation;
  }

  async function requestCommerce(
    userId: string,
    path: string,
    options: { method?: string; body?: unknown; internal?: boolean } = {},
  ): Promise<{ status: number; body: unknown }> {
    const apiBaseUrl = process.env.COMMERCE_API_URL ?? "http://localhost:5000";
    const secret = process.env.INTERNAL_API_SECRET;
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": userId,
        ...(options.internal && secret
          ? { "x-internal-api-secret": secret }
          : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    const text = await response.text();
    let body: unknown = {};
    try {
      body = text ? JSON.parse(text) as unknown : {};
    } catch {
      body = { error: "Commerce API returned invalid JSON" };
    }
    return { status: response.status, body };
  }

  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.json({
      status: "healthy",
      service: "twiggy-genie-agent",
    });
  });

  app.post("/api/conversations", async (_req, res) => {
    const conversationId = randomUUID();
    const conversationToken = randomBytes(32).toString("base64url");
    const userId = `user_${randomUUID().replaceAll("-", "")}`;
    const expiresAt = new Date(Date.now() + CONVERSATION_TTL_MS);

    try {
      await provisionUser(userId);
      await store.create({
        id: conversationId,
        userId,
        history: [],
        accessTokenHash: hashToken(conversationToken),
        expiresAt,
      });

      return res.status(201).json({
        conversationId,
        conversationToken,
        expiresAt,
      });
    } catch (error) {
      console.error("Conversation creation failed:", error);
      return res.status(500).json({ error: "Could not create conversation." });
    }
  });

  app.get("/api/conversations/:id", async (req, res) => {
    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;

      const messages = conversation.history.flatMap((entry) => {
        const text = entry.parts
          ?.flatMap((part) => typeof part.text === "string" ? [part.text] : [])
          .join("\n")
          .trim();
        if (!text || (entry.role !== "user" && entry.role !== "model")) return [];
        return [{ role: entry.role === "model" ? "assistant" : "user", content: text }];
      });

      return res.json({
        conversationId: conversation.id,
        messages,
        confirmationPending: Boolean(
          conversation.pendingConfirmationToken &&
          conversation.pendingPreviewAt &&
          !isPreviewExpired(conversation.pendingPreviewAt),
        ),
      });
    } catch (error) {
      console.error("Conversation retrieval failed:", error);
      return res.status(500).json({ error: "Could not retrieve conversation." });
    }
  });

  app.get("/api/conversations/:id/profile", async (req, res) => {
    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;
      const result = await requestCommerce(conversation.userId, "/api/profile", {
        internal: true,
      });
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Profile retrieval failed:", error);
      return res.status(502).json({ error: "Could not retrieve the profile." });
    }
  });

  app.patch("/api/conversations/:id/profile", async (req, res) => {
    const profileSchema = z.object({
      diet: z.enum(["veg", "egg", "nonveg", "vegan", "jain", "unspecified"]).optional(),
      allergens: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
      city: z.string().trim().min(1).max(100).optional(),
      address: z.string().trim().max(300).nullable().optional(),
      addressLat: z.number().min(-90).max(90).nullable().optional(),
      addressLng: z.number().min(-180).max(180).nullable().optional(),
      defaultBudget: z.number().int().min(1).max(100000).optional(),
    }).strict();
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      return res.status(400).json({ error: "Invalid or empty profile update." });
    }

    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;
      const result = await requestCommerce(conversation.userId, "/api/profile", {
        method: "PATCH",
        body: parsed.data,
        internal: true,
      });
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Profile update failed:", error);
      return res.status(502).json({ error: "Could not update the profile." });
    }
  });

  app.get("/api/conversations/:id/cart", async (req, res) => {
    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;
      const result = await requestCommerce(conversation.userId, "/api/cart");
      if (result.status === 404) {
        return res.json({ cart: null, summary: { itemCount: 0, subtotal: 0, currency: "INR" } });
      }
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Cart retrieval failed:", error);
      return res.status(502).json({ error: "Could not retrieve the cart." });
    }
  });

  app.get("/api/conversations/:id/orders", async (req, res) => {
    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;
      const result = await requestCommerce(conversation.userId, "/api/orders");
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Order retrieval failed:", error);
      return res.status(502).json({ error: "Could not retrieve orders." });
    }
  });

  app.get("/api/conversations/:id/restaurants", async (req, res) => {
    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;
      const query = new URLSearchParams();
      for (const key of ["city", "cuisine", "minRating", "isOpen", "vegetarianOnly"]) {
        const value = req.query[key];
        if (typeof value === "string" && value.trim()) query.set(key, value);
      }
      const result = await requestCommerce(
        conversation.userId,
        `/api/restaurants${query.size ? `?${query.toString()}` : ""}`,
      );
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Restaurant search failed:", error);
      return res.status(502).json({ error: "Could not search restaurants." });
    }
  });

  app.get("/api/conversations/:id/restaurants/:restaurantId/menu", async (req, res) => {
    try {
      const conversation = await findAuthorizedConversation(req, res);
      if (!conversation) return;
      const query = new URLSearchParams();
      for (const key of ["vegType", "jainFriendly", "maxPrice", "maxSpice", "excludeAllergens"]) {
        const value = req.query[key];
        if (typeof value === "string" && value.trim()) query.set(key, value);
      }
      const queryString = query.size ? `?${query.toString()}` : "";
      const result = await requestCommerce(
        conversation.userId,
        `/api/restaurants/${encodeURIComponent(String(req.params.restaurantId))}/menu${queryString}`,
      );
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Menu retrieval failed:", error);
      return res.status(502).json({ error: "Could not retrieve the menu." });
    }
  });

  app.post("/internal/conversations", async (req, res) => {
    const secret = req.header("x-internal-api-secret");

    if (!secret || secret !== process.env.INTERNAL_API_SECRET) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const parsed = z.object({
      userId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    }).strict().safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid user ID" });
    }

    const conversationId = randomUUID();
    const conversationToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + CONVERSATION_TTL_MS);

    try {
      await store.create({
        id: conversationId,
        userId: parsed.data.userId,
        history: [],
        accessTokenHash: hashToken(conversationToken),
        expiresAt,
      });

      return res.status(201).json({
        conversationId,
        conversationToken,
        expiresAt,
      });
    } catch (error) {
      console.error("Internal conversation creation failed:", error);
      return res.status(500).json({
        error: "Could not create conversation.",
      });
    }
  });
  app.post("/api/conversations/:id/revoke", async (req, res) => {
  const conversationId = req.params.id;
  const token = req.header("x-conversation-token");

  if (!z.string().uuid().safeParse(conversationId).success) {
    return res.status(400).json({
      error: "Invalid conversation ID.",
    });
  }

  try {
    const conversation = await store.findById(conversationId);

    if (!conversation) {
      return res.status(404).json({
        error: "Conversation not found.",
      });
    }

    if (!token || !tokenMatches(token, conversation.accessTokenHash)) {
      return res.status(401).json({
        error: "Invalid conversation access token.",
      });
    }

    if (
      conversation.revokedAt !== null ||
      conversation.expiresAt.getTime() <= Date.now()
    ) {
      return res.status(410).json({
        error: "Conversation has expired or been revoked.",
      });
    }

    await store.revoke(conversationId);

    return res.json({
      success: true,
      message: "Conversation revoked successfully.",
    });
  } catch (error) {
  if (
    error instanceof Error &&
    error.message === "Conversation is currently being processed"
  ) {
    return res.status(409).json({
      error: "Conversation is currently being processed. Retry revocation shortly.",
    });
  }

  console.error("Conversation revocation failed:", error);

  return res.status(500).json({
    error: "Could not revoke conversation.",
  });
}
});
  app.post("/api/chat", async (req, res) => {
    const parsed = chatSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Please provide a valid message and conversation ID.",
        details: parsed.error.flatten(),
      });
    }

    const suppliedConversationId = parsed.data.conversationId;
    const suppliedToken = req.header("x-conversation-token");
    let leaseLost = false;
let leaseHeartbeat: NodeJS.Timeout | undefined;
let heartbeatInFlight: Promise<void> | undefined;
    let conversationId: string|undefined;
    let state: ConversationRecord;
    let newConversationToken: string | undefined;
    let leaseToken: string | undefined;
let leaseAcquired = false;
    try {
      if (suppliedConversationId) {
        const existing = await store.findById(
          suppliedConversationId
        );

        if (!existing) {
          return res.status(404).json({
            error: "Conversation not found or expired.",
          });
        }

        if (
          !suppliedToken ||
          !tokenMatches(suppliedToken, existing.accessTokenHash)
        ) {
          return res.status(401).json({
            error: "Invalid conversation access token.",
          });
        }
        if (
          existing.revokedAt !== null ||
          existing.expiresAt.getTime() <= Date.now()
        ) {
          return res.status(410).json({
            error: "Conversation has expired or been revoked.",
          });
        }


        conversationId = suppliedConversationId;
        state = existing;
      } else {
        conversationId = randomUUID();
        newConversationToken = randomBytes(32).toString("base64url");

        const userId = `user_${randomUUID().replace(/-/g, "")}`;

        await provisionUser(userId);

        state = {
          id: conversationId,
          userId,
          history: [],
          accessTokenHash: hashToken(newConversationToken),
          pendingConfirmationToken: null,
          pendingPreviewAt: null,
          expiresAt: new Date(Date.now() + CONVERSATION_TTL_MS),
          revokedAt: null,
          version: 0,
processingUntil: null,
processingToken: null,

        };

        await store.create({
          id: state.id,
          userId: state.userId,
          history: state.history,
          accessTokenHash: state.accessTokenHash,
          expiresAt: state.expiresAt,
        });
      }
      leaseToken = randomUUID();

leaseAcquired = await store.acquireLease(
  conversationId,
  state.version,
  leaseToken,
  120_000,
);

if (!leaseAcquired) {
  return res.status(409).json({
    error: "This conversation is currently being processed. Please retry shortly.",
  });
}
leaseHeartbeat = setInterval(() => {
  if (heartbeatInFlight || leaseLost) return;

  heartbeatInFlight = (async () => {
    try {
      const renewed = await store.renewLease(
        conversationId!,
        leaseToken!,
        LEASE_DURATION_MS,
      );

      if (!renewed) {
        leaseLost = true;
      }
    } catch (error) {
      leaseLost = true;
      console.error("Conversation lease renewal failed:", error);
    }
  })().finally(() => {
    heartbeatInFlight = undefined;
  });
}, LEASE_RENEW_INTERVAL_MS);

leaseHeartbeat.unref();
      const message = parsed.data.message;
      const cancellation = isCancellation(message);

      const previewExpired = isPreviewExpired(
        state.pendingPreviewAt
      );

      const pendingConfirmationToken =
        previewExpired || cancellation
          ? undefined
          : state.pendingConfirmationToken ?? undefined;

      const pendingPreviewAt =
        previewExpired || cancellation
          ? undefined
          : state.pendingPreviewAt?.getTime();

      const runArguments = [
        state.userId,
        message,
        state.history,
        {
          pendingConfirmationToken,
          pendingPreviewAt,
          explicitApproval:
            !cancellation &&
            isExplicitApproval(message) &&
            Boolean(pendingConfirmationToken),
        }
      ] as const;

      const result = dependencies.agentDependencies
        ? await executeAgent(
            ...runArguments,
            dependencies.agentDependencies,
          )
        : await executeAgent(...runArguments);
      if (heartbeatInFlight) {
  await heartbeatInFlight;
}

if (leaseLost) {
  return res.status(409).json({
    error: "Conversation lease was lost. Please retry.",
  });
}
      const updatedExpiresAt = new Date(
        Date.now() + CONVERSATION_TTL_MS
      );
      

      const updated=await store.update(conversationId, state.version,leaseToken, {
        history: result.history as Content[],
        pendingConfirmationToken: cancellation
          ? null
          : result.pendingConfirmationToken ?? null,
        pendingPreviewAt: cancellation
          ? null
          : result.pendingPreviewAt !== undefined
            ? new Date(result.pendingPreviewAt)
            : null,
        expiresAt: updatedExpiresAt,
      });
      if (updated !== 1) {
  return res.status(409).json({
    error: "Conversation changed or its processing lease expired. Please retry.",
  });
}
      return res.json({
        conversationId,
        ...(newConversationToken
          ? { conversationToken: newConversationToken }
          : {}),
        reply: result.reply,
        confirmationPending: Boolean(
          result.pendingConfirmationToken && result.pendingPreviewAt,
        ),
      });
    } catch (error) {
      dependencies.onAgentError?.(error);
      console.error("Agent request failed:", error);

      const status = typeof error === "object" && error !== null && "status" in error &&
        typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : undefined;
      const message = error instanceof Error ? error.message : "";
      const isNetworkError = /fetch failed|econnreset|etimedout|eai_again|socket hang up/i.test(message);

      if (status === 429) {
        return res.status(429).json({
          error: "The AI service is currently rate-limited. Please retry shortly.",
        });
      }

      if (status === 503 || isNetworkError) {
        return res.status(503).json({
          error: "The AI service is temporarily unavailable. Please retry shortly.",
        });
      }

      return res.status(500).json({
        error: "The agent could not process your message.",
      });
    } finally {
  if (leaseHeartbeat) {
    clearInterval(leaseHeartbeat);
  }

  if (heartbeatInFlight) {
    await heartbeatInFlight;
  }

  if (leaseAcquired && leaseToken && conversationId) {
    try {
      await store.releaseLease(conversationId, leaseToken);
    } catch (releaseError) {
      console.error(
        "Conversation lease release failed:",
        releaseError,
      );
    }
  }
}
  });
  
  return app;
}

export const app = createAgentApp();

const PORT = Number(process.env.AGENT_PORT ?? 5002);

const isMainModule =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  app.listen(PORT, () => {
    console.log(`Twiggy Genie Agent running on port ${PORT}`);
  });
}

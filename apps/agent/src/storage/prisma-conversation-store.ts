
import type { Content } from "@google/genai";
import { prisma } from "../lib/prisma.js";

import type {
  ConversationRecord,
  ConversationStore,
  CreateConversationInput,
  UpdateConversationInput,
} from "./conversation-store.js";

export class PrismaConversationStore implements ConversationStore {
  async create(input: CreateConversationInput): Promise<void> {
    await prisma.conversation.create({
      data: {
        id: input.id,
        userId: input.userId,
        history: input.history as never,
        accessTokenHash: input.accessTokenHash,
        expiresAt: input.expiresAt,
      },
    });
  }

  async findById(id: string): Promise<ConversationRecord | null> {
    const conversation = await prisma.conversation.findUnique({
      where: { id },
    });

    if (!conversation) return null;

    return {
      id: conversation.id,
      userId: conversation.userId,
      history: conversation.history as unknown as Content[],
      accessTokenHash: conversation.accessTokenHash,
      pendingConfirmationToken: conversation.pendingConfirmationToken,
      pendingPreviewAt: conversation.pendingPreviewAt,
      expiresAt: conversation.expiresAt,
      revokedAt: conversation.revokedAt,
      version: conversation.version,
      processingUntil: conversation.processingUntil,
      processingToken: conversation.processingToken,
    };
  }

  async acquireLease(
    id: string,
    expectedVersion: number,
    leaseToken: string,
    leaseMs: number,
  ): Promise<boolean> {
    const now = new Date();

    const result = await prisma.conversation.updateMany({
      where: {
        id,
        version: expectedVersion,
        revokedAt: null,
        expiresAt: { gt: now },
        OR: [
          { processingUntil: null },
          { processingUntil: { lt: now } },
        ],
      },
      data: {
        processingUntil: new Date(now.getTime() + leaseMs),
        processingToken: leaseToken,
      },
    });

    return result.count === 1;
  }
async renewLease(
  id: string,
  leaseToken: string,
  leaseMs: number,
): Promise<boolean> {
  const now = new Date();

  const result = await prisma.conversation.updateMany({
    where: {
      id,
      processingToken: leaseToken,
      processingUntil: { gt: now },
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: {
      processingUntil: new Date(now.getTime() + leaseMs),
    },
  });

  return result.count === 1;
}
  async update(
    id: string,
    expectedVersion: number,
    leaseToken: string,
    input: UpdateConversationInput,
  ): Promise<number> {
    const now = new Date();

    const result = await prisma.conversation.updateMany({
      where: {
        id,
        version: expectedVersion,
        processingToken: leaseToken,
        processingUntil: { gt: now },
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        history: input.history as never,
        pendingConfirmationToken: input.pendingConfirmationToken,
        pendingPreviewAt: input.pendingPreviewAt,
        expiresAt: input.expiresAt,
        version: { increment: 1 },
        processingUntil: null,
        processingToken: null,
      },
    });

    return result.count;
  }

  async releaseLease(id: string, leaseToken: string): Promise<void> {
    await prisma.conversation.updateMany({
      where: {
        id,
        processingToken: leaseToken,
      },
      data: {
        processingUntil: null,
        processingToken: null,
      },
    });
  }

  async revoke(id: string): Promise<void> {
  const now = new Date();

  const result = await prisma.conversation.updateMany({
    where: {
      id,
      revokedAt: null,
      OR: [
        { processingUntil: null },
        { processingUntil: { lte: now } },
      ],
    },
    data: {
      revokedAt: now,
      processingUntil: null,
      processingToken: null,
    },
  });

  if (result.count === 1) {
    return;
  }

  const existing = await prisma.conversation.findUnique({
    where: { id },
    select: {
      revokedAt: true,
      processingUntil: true,
    },
  });

  if (
    existing &&
    existing.revokedAt === null &&
    existing.processingUntil !== null &&
    existing.processingUntil.getTime() > Date.now()
  ) {
    throw new Error("Conversation is currently being processed");
  }

  throw new Error("Conversation not found or already revoked");
}
}

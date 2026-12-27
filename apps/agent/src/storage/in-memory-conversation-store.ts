
import type {
  ConversationRecord,
  ConversationStore,
  CreateConversationInput,
  UpdateConversationInput,
} from "./conversation-store.js";

export class InMemoryConversationStore implements ConversationStore {
  private conversations = new Map<string, ConversationRecord>();

  async create(input: CreateConversationInput): Promise<void> {
    this.conversations.set(input.id, {
      ...input,
      pendingConfirmationToken: null,
      pendingPreviewAt: null,
      revokedAt: null,
      version: 0,
      processingUntil: null,
      processingToken: null,
    });
  }

  async findById(id: string): Promise<ConversationRecord | null> {
    return this.conversations.get(id) ?? null;
  }

  async acquireLease(
    id: string,
    expectedVersion: number,
    leaseToken: string,
    leaseMs: number,
  ): Promise<boolean> {
    const existing = this.conversations.get(id);
    const now = Date.now();

    if (
      !existing ||
      existing.version !== expectedVersion ||
      existing.revokedAt !== null ||
      existing.expiresAt.getTime() <= now ||
      (
        existing.processingUntil !== null &&
        existing.processingUntil.getTime() > now
      )
    ) {
      return false;
    }

    this.conversations.set(id, {
      ...existing,
      processingUntil: new Date(now + leaseMs),
      processingToken: leaseToken,
    });

    return true;
  }
  async renewLease(
  id: string,
  leaseToken: string,
  leaseMs: number,
): Promise<boolean> {
  const existing = this.conversations.get(id);
  const now = Date.now();

  if (
    !existing ||
    existing.processingToken !== leaseToken ||
    existing.processingUntil === null ||
    existing.processingUntil.getTime() <= now ||
    existing.revokedAt !== null ||
    existing.expiresAt.getTime() <= now
  ) {
    return false;
  }

  this.conversations.set(id, {
    ...existing,
    processingUntil: new Date(now + leaseMs),
  });

  return true;
}

  async update(
    id: string,
    expectedVersion: number,
    leaseToken: string,
    input: UpdateConversationInput,
  ): Promise<number> {
    const existing = this.conversations.get(id);
    const now = Date.now();

    if (
      !existing ||
      existing.version !== expectedVersion ||
      existing.processingToken !== leaseToken ||
      existing.processingUntil === null ||
      existing.processingUntil.getTime() <= now ||
      existing.revokedAt !== null ||
      existing.expiresAt.getTime() <= now
    ) {
      return 0;
    }

    this.conversations.set(id, {
      ...existing,
      ...input,
      version: existing.version + 1,
      processingUntil: null,
      processingToken: null,
    });

    return 1;
  }

  async releaseLease(id: string, leaseToken: string): Promise<void> {
    const existing = this.conversations.get(id);

    if (!existing || existing.processingToken !== leaseToken) {
      return;
    }

    this.conversations.set(id, {
      ...existing,
      processingUntil: null,
      processingToken: null,
    });
  }

 async revoke(id: string): Promise<void> {
  const existing = this.conversations.get(id);

  if (!existing || existing.revokedAt !== null) {
    throw new Error("Conversation not found or already revoked");
  }

  const now = Date.now();

  if (
    existing.processingUntil !== null &&
    existing.processingUntil.getTime() > now
  ) {
    throw new Error("Conversation is currently being processed");
  }

  this.conversations.set(id, {
    ...existing,
    revokedAt: new Date(),
    processingUntil: null,
    processingToken: null,
  });
}
}

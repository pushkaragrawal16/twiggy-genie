
import type { Content } from "@google/genai";

export type ConversationRecord = {
  id: string;
  userId: string;
  history: Content[];
  accessTokenHash: string;
  pendingConfirmationToken: string | null;
  pendingPreviewAt: Date | null;
  expiresAt: Date;
  revokedAt: Date | null;
  version: number;
  processingUntil: Date | null;
  processingToken: string | null;
};

export type CreateConversationInput = {
  id: string;
  userId: string;
  history: Content[];
  accessTokenHash: string;
  expiresAt: Date;
};

export type UpdateConversationInput = {
  history: Content[];
  pendingConfirmationToken: string | null;
  pendingPreviewAt: Date | null;
  expiresAt: Date;
};

export interface ConversationStore {
  create(input: CreateConversationInput): Promise<void>;

  findById(id: string): Promise<ConversationRecord | null>;

  acquireLease(
    id: string,
    expectedVersion: number,
    leaseToken: string,
    leaseMs: number,
  ): Promise<boolean>;
renewLease(
  id: string,
  leaseToken: string,
  leaseMs: number,
): Promise<boolean>;
  update(
    id: string,
    expectedVersion: number,
    leaseToken: string,
    input: UpdateConversationInput,
  ): Promise<number>;

  releaseLease(id: string, leaseToken: string): Promise<void>;

  revoke(id: string): Promise<void>;
}

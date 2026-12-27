import { describe, it, expect, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { InMemoryConversationStore } from "../src/storage/in-memory-conversation-store.js";

describe("Conversation lease concurrency", () => {
  let store: InMemoryConversationStore;
  let id: string;

  beforeEach(async () => {
    store = new InMemoryConversationStore();
    id = randomUUID();

    await store.create({
      id,
      userId: "test-user",
      history: [],
      accessTokenHash: "test-hash",
      expiresAt: new Date(Date.now() + 60_000),
    });
  });

  it("allows only one simultaneous lease acquisition", async () => {
    const results = await Promise.all([
      store.acquireLease(id, 0, "owner-A", 10_000),
      store.acquireLease(id, 0, "owner-B", 10_000),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("rejects updates from an incorrect lease owner", async () => {
    expect(await store.acquireLease(id, 0, "owner-A", 10_000)).toBe(true);

    const updated = await store.update(id, 0, "owner-B", {
      history: [],
      pendingConfirmationToken: null,
      pendingPreviewAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(updated).toBe(0);
  });

  it("allows a new owner to acquire an expired lease", async () => {
    expect(await store.acquireLease(id, 0, "owner-A", 0)).toBe(true);
    expect(await store.acquireLease(id, 0, "owner-B", 10_000)).toBe(true);
  });

  it("prevents an old owner from updating or releasing a new owner's lease", async () => {
    expect(await store.acquireLease(id, 0, "owner-A", 0)).toBe(true);
    expect(await store.acquireLease(id, 0, "owner-B", 10_000)).toBe(true);

    await store.releaseLease(id, "owner-A");

    const updated = await store.update(id, 0, "owner-A", {
      history: [],
      pendingConfirmationToken: null,
      pendingPreviewAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(updated).toBe(0);

    const record = await store.findById(id);
    expect(record?.processingToken).toBe("owner-B");
  });

  it("increments the conversation version exactly once", async () => {
    expect(await store.acquireLease(id, 0, "owner-A", 10_000)).toBe(true);

    const updated = await store.update(id, 0, "owner-A", {
      history: [],
      pendingConfirmationToken: null,
      pendingPreviewAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(updated).toBe(1);

    const record = await store.findById(id);
    expect(record?.version).toBe(1);
    expect(record?.processingToken).toBeNull();
  });
  it("renews an active lease for its current owner", async () => {
  expect(await store.acquireLease(id, 0, "owner-A", 100)).toBe(true);

  const before = await store.findById(id);
  const renewed = await store.renewLease(id, "owner-A", 10_000);
  const after = await store.findById(id);

  expect(renewed).toBe(true);
  expect(after!.processingUntil!.getTime()).toBeGreaterThan(
    before!.processingUntil!.getTime(),
  );
});

it("rejects renewal by an incorrect or expired lease owner", async () => {
  expect(await store.acquireLease(id, 0, "owner-A", 1)).toBe(true);

  expect(await store.renewLease(id, "owner-B", 10_000)).toBe(false);

  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(await store.renewLease(id, "owner-A", 10_000)).toBe(false);
});
});

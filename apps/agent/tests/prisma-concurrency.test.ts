
import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import { prisma } from "../src/lib/prisma.js";
import { PrismaConversationStore } from "../src/storage/prisma-conversation-store.js";

const store = new PrismaConversationStore();
const createdUserIds: string[] = [];

async function createConversation() {
  const userId = `test_${randomUUID().replace(/-/g, "")}`;
  const id = randomUUID();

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

  await store.create({
    id,
    userId,
    history: [],
    accessTokenHash: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
  });

  return id;
}

describe("PostgreSQL conversation lease concurrency", () => {
  afterEach(async () => {
    for (const userId of createdUserIds.splice(0)) {
      await prisma.conversation.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("allows exactly one of two simultaneous lease acquisitions", async () => {
    const id = await createConversation();

    const results = await Promise.all([
      store.acquireLease(id, 0, "owner-A", 10_000),
      store.acquireLease(id, 0, "owner-B", 10_000),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);

    const record = await store.findById(id);
    expect(["owner-A", "owner-B"]).toContain(record?.processingToken);
  });

  it("rejects an update from the wrong lease owner", async () => {
    const id = await createConversation();

    expect(await store.acquireLease(id, 0, "owner-A", 10_000)).toBe(true);

    const updated = await store.update(id, 0, "owner-B", {
      history: [],
      pendingConfirmationToken: null,
      pendingPreviewAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(updated).toBe(0);

    const record = await store.findById(id);
    expect(record?.version).toBe(0);
    expect(record?.processingToken).toBe("owner-A");
  });

  it("allows a new owner to acquire an expired lease", async () => {
    const id = await createConversation();

    expect(await store.acquireLease(id, 0, "owner-A", 1)).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await store.acquireLease(id, 0, "owner-B", 10_000)).toBe(true);

    const record = await store.findById(id);
    expect(record?.processingToken).toBe("owner-B");
  });

  it("prevents an old owner from releasing a new owner's lease", async () => {
    const id = await createConversation();

    expect(await store.acquireLease(id, 0, "owner-A", 1)).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await store.acquireLease(id, 0, "owner-B", 10_000)).toBe(true);

    await store.releaseLease(id, "owner-A");

    const record = await store.findById(id);
    expect(record?.processingToken).toBe("owner-B");
    expect(record?.processingUntil).not.toBeNull();
  });

  it("increments the version exactly once after a successful update", async () => {
    const id = await createConversation();

    expect(await store.acquireLease(id, 0, "owner-A", 10_000)).toBe(true);

    const input = {
      history: [],
      pendingConfirmationToken: null,
      pendingPreviewAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    };

    const firstUpdate = await store.update(id, 0, "owner-A", input);
    const secondUpdate = await store.update(id, 0, "owner-A", input);

    expect(firstUpdate).toBe(1);
    expect(secondUpdate).toBe(0);

    const record = await store.findById(id);
    expect(record?.version).toBe(1);
    expect(record?.processingToken).toBeNull();
  });
  it("refuses to revoke a conversation with an active lease", async () => {
  const id = await createConversation();

  expect(await store.acquireLease(id, 0, "owner-A", 10_000)).toBe(true);

  await expect(store.revoke(id)).rejects.toThrow(
    "Conversation is currently being processed",
  );

  const record = await store.findById(id);

  expect(record?.revokedAt).toBeNull();
  expect(record?.processingToken).toBe("owner-A");
});

it("allows revocation after the processing lease is released", async () => {
  const id = await createConversation();

  expect(await store.acquireLease(id, 0, "owner-A", 10_000)).toBe(true);

  await store.releaseLease(id, "owner-A");
  await store.revoke(id);

  const record = await store.findById(id);

  expect(record?.revokedAt).toBeInstanceOf(Date);
  expect(record?.processingToken).toBeNull();
});
it("renews an active PostgreSQL lease for its current owner", async () => {
  const id = await createConversation();

  expect(await store.acquireLease(id, 0, "owner-A", 100)).toBe(true);

  const before = await store.findById(id);
  const renewed = await store.renewLease(id, "owner-A", 10_000);
  const after = await store.findById(id);

  expect(renewed).toBe(true);
  expect(after!.processingUntil!.getTime()).toBeGreaterThan(
    before!.processingUntil!.getTime(),
  );
});

it("rejects renewal by an incorrect or expired PostgreSQL lease owner", async () => {
  const id = await createConversation();

  expect(await store.acquireLease(id, 0, "owner-A", 1)).toBe(true);

  expect(await store.renewLease(id, "owner-B", 10_000)).toBe(false);

  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(await store.renewLease(id, "owner-A", 10_000)).toBe(false);
});
});

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

const veganUserId = "integration-vegan-user";
const regularUserId = "integration-regular-user";
const jainUserId = "integration-jain-user";

async function resetTestData() {
  await prisma.cartItem.deleteMany({
    where: {
      cart: {
        userId: { in: [veganUserId, regularUserId, jainUserId] },
      },
    },
  });

  await prisma.cart.updateMany({
    where: {
      userId: { in: [veganUserId, regularUserId, jainUserId] },
    },
    data: {
      restaurantId: null,
      version: 0,
    },
  });

  await prisma.dish.updateMany({
    where: {
      id: { in: ["D0001", "D0002"] },
    },
    data: {
      veganStatus: "UNKNOWN",
    },
  });
}

describe("Dietary restrictions: cart API", () => {
  beforeAll(async () => {
    await prisma.user.upsert({
      where: { id: veganUserId },
      update: {
        diet: "vegan",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
      create: {
        id: veganUserId,
        diet: "vegan",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
    });

    await prisma.user.upsert({
      where: { id: jainUserId },
      update: {
        diet: "jain",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
      create: {
        id: jainUserId,
        diet: "jain",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
    });

    await prisma.user.upsert({
      where: { id: regularUserId },
      update: {
        diet: "nonveg",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
      create: {
        id: regularUserId,
        diet: "nonveg",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 1000,
      },
    });

    await prisma.cart.upsert({
      where: { userId: veganUserId },
      update: {},
      create: { userId: veganUserId },
    });

    await prisma.cart.upsert({
      where: { userId: jainUserId },
      update: {},
      create: { userId: jainUserId },
    });

    await prisma.cart.upsert({
      where: { userId: regularUserId },
      update: {},
      create: { userId: regularUserId },
    });

    await resetTestData();
  });

  afterEach(async () => {
    await resetTestData();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        id: { in: [veganUserId, regularUserId, jainUserId] },
      },
    });

    await prisma.dish.updateMany({
      where: {
        id: { in: ["D0001", "D0002"] },
      },
      data: {
        veganStatus: "UNKNOWN",
      },
    });

    await prisma.$disconnect();
  });

  it("rejects adding a dish with UNKNOWN vegan status", async () => {
    const response = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", veganUserId)
      .send({ dishId: "D0001", quantity: 1 });

    expect(response.status).toBe(403);
    expect(response.body.veganStatus).toBe("UNKNOWN");

    const cart = await prisma.cart.findUnique({
      where: { userId: veganUserId },
      include: { items: true },
    });

    expect(cart?.items).toHaveLength(0);
    expect(cart?.version).toBe(0);
  });

  it("rejects increasing quantity when vegan information is UNKNOWN", async () => {
    const cart = await prisma.cart.findUniqueOrThrow({
      where: { userId: veganUserId },
    });

    const item = await prisma.cartItem.create({
      data: {
        cartId: cart.id,
        dishId: "D0001",
        quantity: 1,
        unitPrice: 343,
      },
    });

    await prisma.cart.update({
      where: { id: cart.id },
      data: { restaurantId: "R001" },
    });

    const response = await request(app)
      .patch(`/api/cart/items/${item.id}`)
      .set("x-user-id", veganUserId)
      .send({ quantity: 2 });

    expect(response.status).toBe(403);
    expect(response.body.veganStatus).toBe("UNKNOWN");

    const unchangedItem = await prisma.cartItem.findUnique({
      where: { id: item.id },
    });

    const unchangedCart = await prisma.cart.findUnique({
      where: { id: cart.id },
    });

    expect(unchangedItem?.quantity).toBe(1);
    expect(unchangedCart?.version).toBe(0);
  });

  it("allows a verified vegan dish for a vegan user", async () => {
    await prisma.dish.update({
      where: { id: "D0001" },
      data: { veganStatus: "VERIFIED_VEGAN" },
    });

    const response = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", veganUserId)
      .send({ dishId: "D0001", quantity: 1 });

    expect(response.status).toBe(200);

    const cart = await prisma.cart.findUnique({
      where: { userId: veganUserId },
      include: { items: true },
    });

    expect(cart?.items).toHaveLength(1);
    expect(cart?.items[0].dishId).toBe("D0001");
    expect(cart?.items[0].quantity).toBe(1);
    expect(cart?.version).toBe(1);
  });

  it("does not impose vegan verification on a non-vegan user", async () => {
    const response = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", regularUserId)
      .send({ dishId: "D0001", quantity: 1 });

    expect(response.status).toBe(200);

    const cart = await prisma.cart.findUnique({
      where: { userId: regularUserId },
      include: { items: true },
    });

    expect(cart?.items).toHaveLength(1);
    expect(cart?.items[0].dishId).toBe("D0001");
  });

  it("rejects a vegetarian dish without a Jain-friendly classification", async () => {
    const response = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", jainUserId)
      .send({ dishId: "D0001", quantity: 1 });

    expect(response.status).toBe(403);
    expect(response.body.error).toContain("Jain preference");

    const cart = await prisma.cart.findUnique({
      where: { userId: jainUserId },
      include: { items: true },
    });
    expect(cart?.items).toHaveLength(0);
  });

  it("allows a verified dish explicitly listed as Jain friendly", async () => {
    const response = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", jainUserId)
      .send({ dishId: "D0003", quantity: 1 });

    expect(response.status).toBe(200);
    const cart = await prisma.cart.findUnique({
      where: { userId: jainUserId },
      include: { items: true },
    });
    expect(cart?.items.map((item) => item.dishId)).toEqual(["D0003"]);
  });

  it("rejects a non-vegetarian dish even if incorrectly marked VERIFIED_VEGAN", async () => {
    await prisma.dish.update({
      where: { id: "D0002" },
      data: { veganStatus: "VERIFIED_VEGAN" },
    });

    const response = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", veganUserId)
      .send({ dishId: "D0002", quantity: 1 });

    expect(response.status).toBe(403);
    expect(response.body.error).toBe(
      "This dish does not satisfy your vegan preference"
    );

    const cart = await prisma.cart.findUnique({
      where: { userId: veganUserId },
      include: { items: true },
    });

    expect(cart?.items).toHaveLength(0);
    expect(cart?.version).toBe(0);
  });
});

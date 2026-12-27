import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { randomUUID } from "node:crypto";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

const userId = "allergen-order-safety-test-user";
const dishId = "D0001";
const restaurantId = "R001";

async function seedCart() {
  const cart = await prisma.cart.findUniqueOrThrow({
    where: { userId },
  });

  await prisma.cartItem.deleteMany({
    where: { cartId: cart.id },
  });

  await prisma.cart.update({
    where: { id: cart.id },
    data: {
      restaurantId,
      version: 0,
    },
  });

  await prisma.cartItem.create({
    data: {
      cartId: cart.id,
      dishId,
      quantity: 1,
      unitPrice: 343,
    },
  });
}

async function clearTestState() {
  await prisma.orderConfirmation.deleteMany({
    where: { userId },
  });

  const cart = await prisma.cart.findUnique({
    where: { userId },
  });

  if (cart) {
    await prisma.cartItem.deleteMany({
      where: { cartId: cart.id },
    });

    await prisma.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: null,
        version: 0,
      },
    });
  }
}

describe("Order dietary and allergen safety", () => {
  beforeAll(async () => {
    await prisma.user.upsert({
      where: { id: userId },
      update: {
        diet: "nonveg",
        allergens: ["peanut"],
        city: "Mumbai",
        address: "Test delivery address",
        addressLat: 19.076,
        addressLng: 72.8777,
        defaultBudget: 1000,
      },
      create: {
        id: userId,
        diet: "nonveg",
        allergens: ["peanut"],
        city: "Mumbai",
        address: "Test delivery address",
        addressLat: 19.076,
        addressLng: 72.8777,
        defaultBudget: 1000,
      },
    });

    await prisma.cart.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    await prisma.dish.update({
      where: { id: dishId },
      data: {
        allergenInfoStatus: "UNKNOWN",
        veganStatus: "UNKNOWN",
      },
    });
  });

  afterEach(async () => {
    await clearTestState();
  });

  afterAll(async () => {
    await clearTestState();

    await prisma.cart.deleteMany({
      where: { userId },
    });

    await prisma.user.deleteMany({
      where: { id: userId },
    });

    await prisma.dish.update({
      where: { id: dishId },
      data: {
        allergenInfoStatus: "UNKNOWN",
        veganStatus: "UNKNOWN",
      },
    });

    await prisma.$disconnect();
  });

  it("rejects order preview when allergen information is unverified", async () => {
    await seedCart();

    const confirmationsBefore =
      await prisma.orderConfirmation.count({
        where: { userId },
      });

    const response = await request(app)
      .post("/api/orders/preview")
      .set("x-user-id", userId)
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.error).toContain(
      "unverified allergen information"
    );
    expect(response.body.dishIds).toContain(dishId);

    const confirmationsAfter =
      await prisma.orderConfirmation.count({
        where: { userId },
      });

    expect(confirmationsAfter).toBe(confirmationsBefore);

    const cart = await prisma.cart.findUnique({
      where: { userId },
      include: { items: true },
    });

    expect(cart?.items).toHaveLength(1);
    expect(cart?.items[0].dishId).toBe(dishId);
  });

  it("rejects direct confirmation without consuming token or creating an order", async () => {
    await seedCart();

    const cart = await prisma.cart.findUniqueOrThrow({
      where: { userId },
    });

    const token = randomUUID();

    await prisma.orderConfirmation.create({
      data: {
        id: token,
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        totalAmount: 343,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });

    const ordersBefore = await prisma.order.count({
      where: { userId },
    });

    const response = await request(app)
      .post("/api/orders/confirm")
      .set("x-user-id", userId)
      .send({ confirmationToken: token });

    expect(response.status).toBe(403);
    expect(response.body.error).toContain(
      "unverified allergen information"
    );

    const confirmation =
      await prisma.orderConfirmation.findUnique({
        where: { id: token },
      });

    expect(confirmation?.consumedAt).toBeNull();

    const ordersAfter = await prisma.order.count({
      where: { userId },
    });

    expect(ordersAfter).toBe(ordersBefore);

    const unchangedCart = await prisma.cart.findUnique({
      where: { userId },
      include: { items: true },
    });

    expect(unchangedCart?.items).toHaveLength(1);
    expect(unchangedCart?.items[0].dishId).toBe(dishId);
    expect(unchangedCart?.items[0].quantity).toBe(1);
    expect(unchangedCart?.version).toBe(cart.version);
  });

  it("rejects an order preview containing a dish not listed as Jain friendly", async () => {
    await prisma.user.update({
      where: { id: userId },
      data: { diet: "jain", allergens: [] },
    });
    await seedCart();

    const response = await request(app)
      .post("/api/orders/preview")
      .set("x-user-id", userId)
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.error).toContain("Jain preference");
    expect(response.body.dishIds).toContain(dishId);
    expect(await prisma.order.count({ where: { userId } })).toBe(0);
    expect(await prisma.orderConfirmation.count({ where: { userId } })).toBe(0);
  });
});

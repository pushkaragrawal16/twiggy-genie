import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

const userId = "successful-order-lifecycle-test-user";
const dishId = "D0001";
const restaurantId = "R001";

describe("Successful order lifecycle", () => {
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

    const cart = await prisma.cart.upsert({
      where: { userId },
      update: {
        restaurantId,
        version: 0,
      },
      create: {
        userId,
        restaurantId,
      },
    });

    await prisma.cartItem.deleteMany({
      where: { cartId: cart.id },
    });

    await prisma.dish.update({
      where: { id: dishId },
      data: {
        allergenInfoStatus: "VERIFIED",
        veganStatus: "UNKNOWN",
        allergens: [],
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
  });

  afterAll(async () => {
    // Delete the order first because it references its confirmation.
    await prisma.order.deleteMany({
      where: { userId },
    });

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

      await prisma.cart.delete({
        where: { id: cart.id },
      });
    }

    await prisma.user.deleteMany({
      where: { id: userId },
    });

    // Restore the original dataset classification.
    await prisma.dish.update({
      where: { id: dishId },
      data: {
        allergenInfoStatus: "UNKNOWN",
        veganStatus: "UNKNOWN",
      },
    });

    await prisma.$disconnect();
  });

  it("previews and confirms a safe order exactly once", async () => {
    const initialCart = await prisma.cart.findUniqueOrThrow({
      where: { userId },
    });

    const initialOrderCount = await prisma.order.count({
      where: { userId },
    });

    // Step 1: Generate the order preview.
    const preview = await request(app)
      .post("/api/orders/preview")
      .set("x-user-id", userId)
      .send({});

    expect(preview.status).toBe(200);
    expect(preview.body.confirmationRequired).toBe(true);
    expect(preview.body.confirmationToken).toBeTruthy();
    expect(preview.body.pricing.totalAmount).toBe(343);
    expect(preview.body.items).toHaveLength(1);
    expect(preview.body.items[0].dishId).toBe(dishId);

    const token = preview.body.confirmationToken as string;

    const confirmationBefore = await prisma.orderConfirmation.findUnique({
      where: { id: token },
    });

    expect(confirmationBefore).not.toBeNull();
    expect(confirmationBefore?.consumedAt).toBeNull();
    expect(confirmationBefore?.cartVersion).toBe(initialCart.version);

    // Step 2: Explicitly confirm using the returned token.
    const confirmation = await request(app)
      .post("/api/orders/confirm")
      .set("x-user-id", userId)
      .send({ confirmationToken: token });

    expect(confirmation.status).toBe(201);
    expect(confirmation.body.message).toBe("Order placed successfully");
    expect(confirmation.body.order.status).toBe("PLACED");
    expect(confirmation.body.order.totalAmount).toBe(343);
    expect(confirmation.body.order.items).toHaveLength(1);
    expect(confirmation.body.order.items[0].dishId).toBe(dishId);

    // Step 3: Verify the token was consumed.
    const confirmationAfter = await prisma.orderConfirmation.findUnique({
      where: { id: token },
    });

    expect(confirmationAfter?.consumedAt).not.toBeNull();

    // Step 4: Verify exactly one order was created.
    const finalOrderCount = await prisma.order.count({
      where: { userId },
    });

    expect(finalOrderCount).toBe(initialOrderCount + 1);

    // Step 5: Verify cart was cleared and version incremented.
    const finalCart = await prisma.cart.findUnique({
      where: { userId },
      include: { items: true },
    });

    expect(finalCart?.items).toHaveLength(0);
    expect(finalCart?.restaurantId).toBeNull();
    expect(finalCart?.version).toBe(initialCart.version + 1);

    // Step 6: Reusing the same token must fail.
    const duplicateConfirmation = await request(app)
      .post("/api/orders/confirm")
      .set("x-user-id", userId)
      .send({ confirmationToken: token });

    expect(duplicateConfirmation.status).toBe(409);
    expect(duplicateConfirmation.body.error).toContain(
      "already been used"
    );

    expect(
      await prisma.order.count({ where: { userId } })
    ).toBe(initialOrderCount + 1);
  });
});

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import {
  BUDGET_OVERRIDE_TTL_MS,
  clearBudgetOverridesForTests,
  consumeBudgetOverride,
  issueBudgetOverride,
} from "../src/lib/budget-override.js";

const userId = "budget-override-test-user";
const internalSecret = process.env.INTERNAL_API_SECRET ?? "test-secret";
// D0001 is veg, price 343 in R001. 2x D0001 = 686 > defaultBudget 500.
const vegDishId = "D0001";
const nonVegDishId = "D0002";

async function resetCart() {
  clearBudgetOverridesForTests();
  await prisma.orderEvent.deleteMany({ where: { order: { userId } } });
  await prisma.orderItem.deleteMany({ where: { order: { userId } } });
  await prisma.order.deleteMany({ where: { userId } });
  await prisma.orderConfirmation.deleteMany({ where: { userId } });
  const cart = await prisma.cart.findUnique({ where: { userId } });
  if (cart) {
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    await prisma.cart.update({
      where: { id: cart.id },
      data: { restaurantId: null, version: 0 },
    });
  }
  await prisma.user.update({
    where: { id: userId },
    data: {
      diet: "veg",
      allergens: [],
      defaultBudget: 500,
      address: "12 MG Road, Mumbai",
      addressLat: 19.076,
      addressLng: 72.8777,
    },
  });
}

describe("One-time budget override store", () => {
  afterEach(() => clearBudgetOverridesForTests());

  it("enforces exact binding, single use, and expiry", () => {
    const record = issueBudgetOverride({
      userId: "u1",
      dishId: "D1",
      quantity: 2,
      cartVersion: 0,
      projectedSubtotal: 686,
      now: 1_000,
    });

    // Mismatched quantity must fail without consuming.
    expect(
      consumeBudgetOverride({
        token: record.token,
        userId: "u1",
        dishId: "D1",
        quantity: 3,
        cartVersion: 0,
        projectedSubtotal: 1029,
        now: 2_000,
      }),
    ).toEqual({ allowed: false, reason: "OVERRIDE_MISMATCH" });

    // Expired token fails.
    const expired = issueBudgetOverride({
      userId: "u1",
      dishId: "D1",
      quantity: 2,
      cartVersion: 0,
      projectedSubtotal: 686,
      now: 1_000,
    });
    expect(
      consumeBudgetOverride({
        token: expired.token,
        userId: "u1",
        dishId: "D1",
        quantity: 2,
        cartVersion: 0,
        projectedSubtotal: 686,
        now: 1_000 + BUDGET_OVERRIDE_TTL_MS + 1,
      }),
    ).toEqual({ allowed: false, reason: "OVERRIDE_EXPIRED" });

    // Exact match succeeds once and cannot be reused.
    expect(
      consumeBudgetOverride({
        token: record.token,
        userId: "u1",
        dishId: "D1",
        quantity: 2,
        cartVersion: 0,
        projectedSubtotal: 686,
        now: 2_000,
      }),
    ).toEqual({ allowed: true });

    expect(
      consumeBudgetOverride({
        token: record.token,
        userId: "u1",
        dishId: "D1",
        quantity: 2,
        cartVersion: 0,
        projectedSubtotal: 686,
        now: 2_000,
      }),
    ).toEqual({ allowed: false, reason: "OVERRIDE_ALREADY_USED" });
  });
});

describe("Cart API one-time budget override integration", () => {
  beforeAll(async () => {
    process.env.INTERNAL_API_SECRET ??= internalSecret;
    await prisma.user.upsert({
      where: { id: userId },
      update: {
        diet: "veg",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 500,
      },
      create: {
        id: userId,
        diet: "veg",
        allergens: [],
        city: "Mumbai",
        defaultBudget: 500,
      },
    });
    await prisma.cart.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    await resetCart();
  });

  afterEach(async () => {
    await resetCart();
  });

  afterAll(async () => {
    await resetCart();
    await prisma.cart.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("rejects normal over-budget additions with HTTP 422", async () => {
    const res = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({ dishId: vegDishId, quantity: 2 });

    expect(res.status).toBe(422);
    expect(res.body.budget).toBe(500);
    expect(res.body.projectedSubtotal).toBe(686);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    expect(user?.defaultBudget).toBe(500);
  });

  it("requires internal authentication to issue an override token", async () => {
    const res = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .send({ dishId: vegDishId, quantity: 2 });

    expect(res.status).toBe(401);
  });

  it("rejects an override token after the cart version changes", async () => {
    const issue = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });
    expect(issue.status).toBe(201);

    const cart = await prisma.cart.findUniqueOrThrow({ where: { userId } });
    await prisma.cart.update({
      where: { id: cart.id },
      data: { version: { increment: 1 } },
    });

    const staleAdd = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({
        dishId: vegDishId,
        quantity: 2,
        budgetOverrideToken: issue.body.budgetOverrideToken,
      });

    expect(staleAdd.status).toBe(403);
    expect(staleAdd.body.reason).toBe("OVERRIDE_MISMATCH");
  });

  it("allows an explicit one-time override without mutating defaultBudget and blocks reuse", async () => {
    const issue = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });

    expect(issue.status).toBe(201);
    expect(issue.body.budget).toBe(500);
    expect(issue.body.projectedSubtotal).toBe(686);
    const token = issue.body.budgetOverrideToken as string;
    expect(token).toBeTruthy();

    const add = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({ dishId: vegDishId, quantity: 2, budgetOverrideToken: token });

    expect(add.status).toBe(200);
    expect(add.body.budgetOverrideApplied).toBe(true);
    expect(add.body.budget).toBe(500);
    expect(add.body.summary.subtotal).toBe(686);

    // Saved defaultBudget remains unchanged at 500.
    const user = await prisma.user.findUnique({ where: { id: userId } });
    expect(user?.defaultBudget).toBe(500);

    // Reusing the same override token for another addition is rejected.
    const replay = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({ dishId: vegDishId, quantity: 2, budgetOverrideToken: token });

    expect(replay.status).toBe(403);
    expect(replay.body.reason).toBe("OVERRIDE_ALREADY_USED");
  });

  it("never issues or honors an override that violates dietary or allergen restrictions", async () => {
    // Vegetarian user requesting nonveg dish.
    const nonVegIssue = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: nonVegDishId, quantity: 2 });
    expect(nonVegIssue.status).toBe(403);

    // User with allergen restriction requesting UNKNOWN-status dish.
    await prisma.user.update({
      where: { id: userId },
      data: { allergens: ["peanut"] },
    });
    const allergenIssue = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });
    expect(allergenIssue.status).toBe(403);
    expect(allergenIssue.body.error).toContain("unverified");

    // Even a pre-issued valid token cannot bypass allergen checks added later.
    await prisma.user.update({ where: { id: userId }, data: { allergens: [] } });
    const issued = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });
    expect(issued.status).toBe(201);

    await prisma.user.update({
      where: { id: userId },
      data: { allergens: ["peanut"] },
    });
    const bypassAttempt = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({
        dishId: vegDishId,
        quantity: 2,
        budgetOverrideToken: issued.body.budgetOverrideToken,
      });
    expect(bypassAttempt.status).toBe(403);
    expect(bypassAttempt.body.error).toContain("unverified");
  });

  it("allows preview and confirmation for an authorized over-budget cart, and invalidates on cart change", async () => {
    const issue = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });
    expect(issue.status).toBe(201);

    const add = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({
        dishId: vegDishId,
        quantity: 2,
        budgetOverrideToken: issue.body.budgetOverrideToken,
      });
    expect(add.status).toBe(200);
    expect(add.body.budgetOverrideApplied).toBe(true);

    // Preview succeeds for the exact authorized cart version and total.
    const preview = await request(app)
      .post("/api/orders/preview")
      .set("x-user-id", userId)
      .send({});
    expect(preview.status).toBe(200);
    expect(preview.body.confirmationRequired).toBe(true);
    expect(preview.body.pricing.totalAmount).toBe(686);

    // Confirm succeeds with explicit confirmation token, leaving defaultBudget unchanged.
    const confirm = await request(app)
      .post("/api/orders/confirm")
      .set("x-user-id", userId)
      .send({ confirmationToken: preview.body.confirmationToken });
    expect(confirm.status).toBe(201);
    expect(confirm.body.order.totalAmount).toBe(686);

    const userAfter = await prisma.user.findUnique({ where: { id: userId } });
    expect(userAfter?.defaultBudget).toBe(500);

    // Reset cart to test stale-cart invalidation & unauthorized preview failure.
    await resetCart();
    const issue2 = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });
    const add2 = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({
        dishId: vegDishId,
        quantity: 2,
        budgetOverrideToken: issue2.body.budgetOverrideToken,
      });
    expect(add2.status).toBe(200);

    // Removing or modifying cart bumps cart.version -> authorization is invalidated.
    const cartRecord = await prisma.cart.findUniqueOrThrow({
      where: { userId },
      include: { items: true },
    });
    await prisma.cart.update({
      where: { id: cartRecord.id },
      data: { version: cartRecord.version + 1 },
    });

    const stalePreview = await request(app)
      .post("/api/orders/preview")
      .set("x-user-id", userId)
      .send({});
    expect(stalePreview.status).toBe(422);
    expect(stalePreview.body.error).toContain("exceeds your default budget");
  });

  it("preserves over-budget authorization when confirmation fails a fresh allergen check", async () => {
    const issue = await request(app)
      .post("/api/cart/items/budget-override")
      .set("x-user-id", userId)
      .set("x-internal-api-secret", process.env.INTERNAL_API_SECRET!)
      .send({ dishId: vegDishId, quantity: 2 });
    expect(issue.status).toBe(201);

    const add = await request(app)
      .post("/api/cart/items")
      .set("x-user-id", userId)
      .send({
        dishId: vegDishId,
        quantity: 2,
        budgetOverrideToken: issue.body.budgetOverrideToken,
      });
    expect(add.status).toBe(200);

    const preview = await request(app)
      .post("/api/orders/preview")
      .set("x-user-id", userId)
      .send({});
    expect(preview.status).toBe(200);

    await prisma.user.update({ where: { id: userId }, data: { allergens: ["peanut"] } });
    const rejected = await request(app)
      .post("/api/orders/confirm")
      .set("x-user-id", userId)
      .send({ confirmationToken: preview.body.confirmationToken });
    expect(rejected.status).toBe(403);

    await prisma.user.update({ where: { id: userId }, data: { allergens: [] } });
    const confirmed = await request(app)
      .post("/api/orders/confirm")
      .set("x-user-id", userId)
      .send({ confirmationToken: preview.body.confirmationToken });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.order.totalAmount).toBe(686);
  });
});

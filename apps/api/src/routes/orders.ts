
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { normalizeAllergens, validateDishAllergens } from "../lib/allergens.js";
import {
  consumeOverBudgetCartAuthorization,
  hasValidOverBudgetCartAuthorization,
} from "../lib/budget-override.js";
import {
  validateDishJainStatus,
  validateDishVeganStatus,
  validateDishVegetarianStatus,
} from "../lib/dietary.js";

const router = Router();

function getUserId(req: import("express").Request) {
  return req.header("x-user-id");
}

function distanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6371;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) ** 2;

  return 2 * earthRadius * Math.asin(Math.sqrt(a));
}

// Shared dietary and allergen validation for preview and confirmation.
function validateCartRestrictions(
  user: {
    diet: string;
    allergens: string[];
  },
  items: Array<{
    dishId: string;
    dish: {
      vegType: string;
      jainFriendly: boolean;
      allergens: string[];
      allergenInfoStatus: "UNKNOWN" | "VERIFIED";
      veganStatus: "UNKNOWN" | "VERIFIED_VEGAN" | "NOT_VEGAN";
    };
  }>
) {
  let normalizedAllergens: string[];

  try {
    normalizedAllergens = normalizeAllergens(user.allergens);
  } catch {
    return {
      valid: false,
      reason: "INVALID_USER_ALLERGEN_PROFILE",
      dishIds: [],
    };
  }

  const userAllergens = new Set(normalizedAllergens);

  const violations: string[] = [];
  const unverifiedDishes: string[] = [];
  const veganViolations: string[] = [];
  const veganUnverifiedDishes: string[] = [];
  const jainViolations: string[] = [];

  for (const item of items) {
    const vegCheck = validateDishVegetarianStatus(item.dish, user.diet);
    const jainCheck = validateDishJainStatus(item.dish, user.diet);
    const veganCheck = validateDishVeganStatus(item.dish, user.diet);
    const allergenCheck = validateDishAllergens(item.dish, [...userAllergens]);

    if (!vegCheck.safe || allergenCheck.reason === "ALLERGEN_CONFLICT") {
      violations.push(item.dishId);
    }

    if (!jainCheck.safe) {
      jainViolations.push(item.dishId);
    }

    if (!veganCheck.safe) {
      if (item.dish.veganStatus === "UNKNOWN") {
        veganUnverifiedDishes.push(item.dishId);
      } else {
        veganViolations.push(item.dishId);
      }
    }

    if (allergenCheck.reason === "ALLERGEN_INFORMATION_UNVERIFIED") {
      unverifiedDishes.push(item.dishId);
    }
  }

  if (unverifiedDishes.length > 0) {
    return {
      valid: false,
      reason: "ALLERGEN_INFORMATION_UNVERIFIED",
      dishIds: unverifiedDishes,
    };
  }

  if (veganUnverifiedDishes.length > 0) {
    return {
      valid: false,
      reason: "VEGAN_INFORMATION_UNVERIFIED",
      dishIds: veganUnverifiedDishes,
    };
  }

  if (veganViolations.length > 0) {
    return {
      valid: false,
      reason: "VEGAN_RESTRICTION_VIOLATION",
      dishIds: veganViolations,
    };
  }

  if (jainViolations.length > 0) {
    return {
      valid: false,
      reason: "JAIN_RESTRICTION_VIOLATION",
      dishIds: jainViolations,
    };
  }

  if (violations.length > 0) {
    return {
      valid: false,
      reason: "DIETARY_RESTRICTION_VIOLATION",
      dishIds: violations,
    };
  }

  return {
    valid: true,
    reason: null,
    dishIds: [],
  };
}

// --------------------------------------------------
// POST /api/orders/preview
// --------------------------------------------------

router.post("/preview", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    if (
      user.addressLat === null ||
      user.addressLng === null ||
      !user.address
    ) {
      return res.status(422).json({
        error: "Delivery address and coordinates are required",
      });
    }

    const cart = await prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: { dish: true },
        },
        restaurant: true,
      },
    });

    if (!cart || cart.items.length === 0 || !cart.restaurant) {
      return res.status(400).json({
        error: "Your cart is empty",
      });
    }

    if (!cart.restaurant.isOpen) {
      return res.status(409).json({
        error: "Restaurant is currently closed",
      });
    }

    // Validate dietary restrictions and allergen information.
    const restrictionCheck = validateCartRestrictions(
      user,
      cart.items
    );

    if (!restrictionCheck.valid) {
      if (
        restrictionCheck.reason ===
        "INVALID_USER_ALLERGEN_PROFILE"
      ) {
        return res.status(409).json({
          error:
            "Your saved allergy profile contains unsupported allergen values. Please update your profile.",
        });
      }

      if (
        restrictionCheck.reason ===
        "ALLERGEN_INFORMATION_UNVERIFIED"
      ) {
        return res.status(403).json({
          error:
            "Order preview cannot be generated because some dishes have unverified allergen information",
          dishIds: restrictionCheck.dishIds,
        });
      }

      if (restrictionCheck.reason === "VEGAN_INFORMATION_UNVERIFIED") {
        return res.status(403).json({
          error: "Order preview cannot be generated because some dishes have unverified vegan information",
          dishIds: restrictionCheck.dishIds,
        });
      }

      if (restrictionCheck.reason === "VEGAN_RESTRICTION_VIOLATION") {
        return res.status(403).json({
          error: "Cart contains dishes that do not satisfy your vegan preference",
          dishIds: restrictionCheck.dishIds,
        });
      }

      if (restrictionCheck.reason === "JAIN_RESTRICTION_VIOLATION") {
        return res.status(403).json({
          error: "Cart contains dishes that do not satisfy your Jain preference",
          dishIds: restrictionCheck.dishIds,
        });
      }

      return res.status(403).json({
        error:
          "Cart contains dishes violating your dietary restrictions",
        dishIds: restrictionCheck.dishIds,
      });
    }

    const subtotal = cart.items.reduce(
      (sum, item) =>
        sum + item.unitPrice * item.quantity,
      0
    );

    if (
      subtotal > user.defaultBudget &&
      !hasValidOverBudgetCartAuthorization({
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        totalAmount: subtotal,
      })
    ) {
      return res.status(422).json({
        error: "Cart exceeds your default budget",
        subtotal,
        budget: user.defaultBudget,
      });
    }

    const distance = distanceKm(
      cart.restaurant.lat,
      cart.restaurant.lng,
      user.addressLat,
      user.addressLng
    );

    // Demo assumption: average delivery speed of 20 km/h.
    const travelMinutes = Math.ceil((distance / 20) * 60);

    const preparationMinutes = Math.max(
      ...cart.items.map((item) => item.dish.prepMinutes)
    );

    const estimatedMinutes =
      preparationMinutes + travelMinutes;

    const totalAmount = subtotal;

    const expiresAt = new Date(
      Date.now() + 5 * 60 * 1000
    );

    const confirmation = await prisma.orderConfirmation.create({
      data: {
        id: randomUUID(),
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        totalAmount,
        expiresAt,
      },
    });

    return res.json({
      message: "Order preview generated",
      confirmationRequired: true,
      confirmationToken: confirmation.id,
      expiresAt,
      cartVersion: cart.version,
      restaurant: {
        id: cart.restaurant.id,
        name: cart.restaurant.name,
      },
      items: cart.items.map((item) => ({
        dishId: item.dishId,
        name: item.dish.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.unitPrice * item.quantity,
      })),
      delivery: {
        address: user.address,
        distanceKm: Number(distance.toFixed(2)),
        preparationMinutes,
        travelMinutes,
        estimatedMinutes,
        etaMethod: "estimated",
      },
      pricing: {
        subtotal,
        deliveryFee: 0,
        totalAmount,
        currency: "INR",
      },
    });
  } catch (error) {
    next(error);
  }
});

// --------------------------------------------------
// POST /api/orders/confirm
// --------------------------------------------------

const confirmOrderSchema = z.object({
  confirmationToken: z.string().uuid(),
});

router.post("/confirm", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const parsed = confirmOrderSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid confirmation token",
        details: parsed.error.flatten(),
      });
    }

    const { confirmationToken } = parsed.data;
    const now = new Date();

    const result = await prisma.$transaction(
      async (tx) => {
        // 1. Find the confirmation belonging to this user.
        const confirmation = await tx.orderConfirmation.findFirst({
          where: {
            id: confirmationToken,
            userId,
          },
        });

        if (!confirmation) {
          throw new Error("CONFIRMATION_NOT_FOUND");
        }

        if (confirmation.consumedAt) {
          throw new Error("CONFIRMATION_ALREADY_USED");
        }

        if (confirmation.expiresAt <= now) {
          throw new Error("CONFIRMATION_EXPIRED");
        }

        // 2. Fetch the latest user and cart state.
        const [user, cart] = await Promise.all([
          tx.user.findUnique({
            where: { id: userId },
          }),
          tx.cart.findUnique({
            where: { id: confirmation.cartId },
            include: {
              items: {
                include: { dish: true },
              },
              restaurant: true,
            },
          }),
        ]);

        if (!user || !cart) {
          throw new Error("USER_OR_CART_NOT_FOUND");
        }

        if (cart.userId !== userId) {
          throw new Error("CART_OWNERSHIP_MISMATCH");
        }

        if (cart.items.length === 0 || !cart.restaurant) {
          throw new Error("CART_EMPTY");
        }

        // 3. Reject stale cart versions.
        if (cart.version !== confirmation.cartVersion) {
          throw new Error("CART_CHANGED");
        }

        // 4. Recalculate the current total.
        const subtotal = cart.items.reduce(
          (sum, item) =>
            sum + item.unitPrice * item.quantity,
          0
        );

        if (subtotal !== confirmation.totalAmount) {
          throw new Error("TOTAL_CHANGED");
        }

        // 5. Recheck restaurant availability.
        if (!cart.restaurant.isOpen) {
          throw new Error("RESTAURANT_CLOSED");
        }

        // 6. Recheck the latest dietary and allergen restrictions.
        const restrictionCheck = validateCartRestrictions(
          user,
          cart.items
        );

        if (
          restrictionCheck.reason ===
          "INVALID_USER_ALLERGEN_PROFILE"
        ) {
          throw new Error("INVALID_USER_ALLERGEN_PROFILE");
        }

        if (
          restrictionCheck.reason ===
          "ALLERGEN_INFORMATION_UNVERIFIED"
        ) {
          throw new Error("ALLERGEN_INFORMATION_UNVERIFIED");
        }

        if (restrictionCheck.reason === "VEGAN_INFORMATION_UNVERIFIED") {
          throw new Error("VEGAN_INFORMATION_UNVERIFIED");
        }

        if (restrictionCheck.reason === "VEGAN_RESTRICTION_VIOLATION") {
          throw new Error("VEGAN_RESTRICTION_VIOLATION");
        }

        if (restrictionCheck.reason === "JAIN_RESTRICTION_VIOLATION") {
          throw new Error("JAIN_RESTRICTION_VIOLATION");
        }

        if (!restrictionCheck.valid) {
          throw new Error("DIETARY_RESTRICTION_VIOLATION");
        }

        // 7. Verify delivery details.
        if (
          !user.address ||
          user.addressLat === null ||
          user.addressLng === null
        ) {
          throw new Error("DELIVERY_ADDRESS_MISSING");
        }

        // 8. Recalculate delivery estimate.
        const distance = distanceKm(
          cart.restaurant.lat,
          cart.restaurant.lng,
          user.addressLat,
          user.addressLng
        );

        const travelMinutes = Math.ceil(
          (distance / 20) * 60
        );

        const preparationMinutes = Math.max(
          ...cart.items.map((item) => item.dish.prepMinutes)
        );

        const estimatedMinutes =
          preparationMinutes + travelMinutes;

        // Consume the over-budget authorization only after every current
        // restaurant, dietary, allergen and delivery check has passed.
        if (
          subtotal > user.defaultBudget &&
          !consumeOverBudgetCartAuthorization({
            userId,
            cartId: cart.id,
            cartVersion: cart.version,
            totalAmount: subtotal,
          })
        ) {
          throw new Error("BUDGET_EXCEEDED");
        }

        // 9. Atomically consume the confirmation token.
        const consumed = await tx.orderConfirmation.updateMany({
          where: {
            id: confirmation.id,
            userId,
            consumedAt: null,
            expiresAt: { gt: now },
            cartVersion: cart.version,
            totalAmount: subtotal,
          },
          data: {
            consumedAt: now,
          },
        });

        if (consumed.count !== 1) {
          throw new Error("CONFIRMATION_ALREADY_USED");
        }

        // 10. Create the order and historical item records.
        const order = await tx.order.create({
          data: {
            userId,
            restaurantId: cart.restaurantId!,
            confirmationId: confirmation.id,
            status: "PLACED",
            totalAmount: subtotal,
            deliveryAddress: user.address,
            deliveryLat: user.addressLat,
            deliveryLng: user.addressLng,
            estimatedMinutes,

            items: {
              create: cart.items.map((item) => ({
                dishId: item.dishId,
                dishName: item.dish.name,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
              })),
            },

            events: {
              create: {
                status: "PLACED",
                message: "Order placed successfully",
              },
            },
          },
          include: {
            items: true,
            restaurant: true,
            events: true,
          },
        });

        // 11. Empty the cart after successful order creation.
        await tx.cartItem.deleteMany({
          where: { cartId: cart.id },
        });

        await tx.cart.update({
          where: { id: cart.id },
          data: {
            restaurantId: null,
            version: { increment: 1 },
          },
        });

        return order;
      },
      {
        isolationLevel: "Serializable",
      }
    );

    return res.status(201).json({
      message: "Order placed successfully",
      order: result,
      summary: {
        orderId: result.id,
        status: result.status,
        totalAmount: result.totalAmount,
        currency: "INR",
        estimatedMinutes: result.estimatedMinutes,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errors: Record<
        string,
        { status: number; message: string }
      > = {
        CONFIRMATION_NOT_FOUND: {
          status: 404,
          message: "Confirmation token not found",
        },
        CONFIRMATION_ALREADY_USED: {
          status: 409,
          message: "Confirmation token has already been used",
        },
        CONFIRMATION_EXPIRED: {
          status: 410,
          message: "Confirmation token has expired",
        },
        USER_OR_CART_NOT_FOUND: {
          status: 404,
          message: "User or cart not found",
        },
        CART_OWNERSHIP_MISMATCH: {
          status: 403,
          message: "Cart does not belong to this user",
        },
        CART_EMPTY: {
          status: 400,
          message: "Cart is empty",
        },
        CART_CHANGED: {
          status: 409,
          message:
            "Cart changed after preview. Generate a new preview.",
        },
        TOTAL_CHANGED: {
          status: 409,
          message:
            "Order total changed. Generate a new preview.",
        },
        BUDGET_EXCEEDED: {
          status: 422,
          message: "Order exceeds your budget",
        },
        RESTAURANT_CLOSED: {
          status: 409,
          message: "Restaurant is currently closed",
        },
        INVALID_USER_ALLERGEN_PROFILE: {
          status: 409,
          message:
            "Your saved allergy profile contains unsupported allergen values. Please update your profile.",
        },
        ALLERGEN_INFORMATION_UNVERIFIED: {
          status: 403,
          message:
            "Order cannot be confirmed because some dishes have unverified allergen information",
        },
        VEGAN_INFORMATION_UNVERIFIED: {
          status: 403,
          message:
            "Order cannot be confirmed because some dishes have unverified vegan information",
        },
        VEGAN_RESTRICTION_VIOLATION: {
          status: 403,
          message:
            "Cart contains dishes that do not satisfy your vegan preference",
        },
        JAIN_RESTRICTION_VIOLATION: {
          status: 403,
          message: "Cart contains dishes that do not satisfy your Jain preference",
        },
        DIETARY_RESTRICTION_VIOLATION: {
          status: 403,
          message:
            "Cart violates your dietary restrictions",
        },
        DELIVERY_ADDRESS_MISSING: {
          status: 422,
          message:
            "Delivery address or coordinates are missing",
        },
      };

      const knownError = errors[error.message];

      if (knownError) {
        return res.status(knownError.status).json({
          error: knownError.message,
        });
      }

      // Prisma transaction serialization conflict.
      if ("code" in error && error.code === "P2034") {
        return res.status(409).json({
          error:
            "Concurrent modification detected. Please retry.",
        });
      }
    }

    next(error);
  }
});

// --------------------------------------------------
// GET /api/orders
// --------------------------------------------------

router.get("/", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const orders = await prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        restaurant: {
          select: {
            id: true,
            name: true,
            city: true,
          },
        },
        items: true,
      },
    });

    return res.json({
      count: orders.length,
      orders,
    });
  } catch (error) {
    next(error);
  }
});

// --------------------------------------------------
// GET /api/orders/:orderId
// --------------------------------------------------

router.get("/:orderId", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const order = await prisma.order.findFirst({
      where: {
        id: req.params.orderId,
        userId,
      },
      include: {
        restaurant: true,
        items: true,
        events: {
          orderBy: {
            createdAt: "asc",
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({
        error: "Order not found",
      });
    }

    return res.json({ order });
  } catch (error) {
    next(error);
  }
});

const nextStatusByCurrent = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
} as const;

// DEMO ONLY: Advance an order to its next status.
// Production status changes should come from trusted internal systems.
router.post(
  "/:orderId/simulate-next-status",
  async (req, res, next) => {
    try {
      const userId = getUserId(req);

      if (!userId) {
        return res.status(401).json({
          error: "Missing x-user-id header",
        });
      }

      const orderId = req.params.orderId;

      const result = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            userId,
          },
        });

        if (!order) {
          throw new Error("ORDER_NOT_FOUND");
        }

        const nextStatus =
          nextStatusByCurrent[
            order.status as keyof typeof nextStatusByCurrent
          ];

        if (!nextStatus) {
          throw new Error("NO_NEXT_STATUS");
        }

        // Compare-and-set: only advance if the status has not changed.
        const updated = await tx.order.updateMany({
          where: {
            id: orderId,
            userId,
            status: order.status,
          },
          data: {
            status: nextStatus,
          },
        });

        if (updated.count !== 1) {
          throw new Error("ORDER_STATUS_CHANGED");
        }

        const updatedOrder = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          include: {
            restaurant: true,
            items: true,
            events: {
              orderBy: {
                createdAt: "asc",
              },
            },
          },
        });

        await tx.orderEvent.create({
          data: {
            orderId,
            status: nextStatus,
            message: `Order status changed to ${nextStatus}`,
          },
        });

        return updatedOrder;
      });

      return res.json({
        message: "Order status updated",
        order: result,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "ORDER_NOT_FOUND") {
          return res.status(404).json({
            error: "Order not found",
          });
        }

        if (
          error.message === "NO_NEXT_STATUS" ||
          error.message === "ORDER_STATUS_CHANGED"
        ) {
          return res.status(409).json({
            error: "Order cannot be advanced to another status",
          });
        }
      }

      next(error);
    }
  }
);

export default router;


import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { normalizeAllergens, validateDishAllergens } from "../lib/allergens.js";
import {
  authorizeOverBudgetCart,
  consumeBudgetOverride,
  issueBudgetOverride,
} from "../lib/budget-override.js";
import {
  validateDishJainStatus,
  validateDishVeganStatus,
  validateDishVegetarianStatus,
} from "../lib/dietary.js";
import { z } from "zod";

const router = Router();

// Temporary development identity.
// Replace with real authentication before deployment.
function getUserId(req: import("express").Request) {
  return req.header("x-user-id");
}

// Normalize the user's saved allergens.
// Reject unsupported values instead of silently ignoring them.
function getNormalizedUserAllergens(allergens: string[]) {
  try {
    return {
      success: true as const,
      allergens: normalizeAllergens(allergens),
    };
  } catch {
    return {
      success: false as const,
      allergens: [],
    };
  }
}

// Create a cart or return the existing cart.
router.post("/", async (req, res, next) => {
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

    const cart = await prisma.cart.upsert({
      where: { userId },
      update: {},
      create: { userId },
      include: {
        items: {
          include: {
            dish: true,
          },
        },
        restaurant: true,
      },
    });

    return res.status(200).json({
      message: "Cart ready",
      cart,
    });
  } catch (error) {
    next(error);
  }
});

// Retrieve the user's cart.
router.get("/", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const cart = await prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            dish: true,
          },
        },
        restaurant: true,
      },
    });

    if (!cart) {
      return res.status(404).json({
        error: "Cart not found",
      });
    }

    const subtotal = cart.items.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    );

    return res.json({
      cart,
      summary: {
        itemCount: cart.items.reduce(
          (sum, item) => sum + item.quantity,
          0
        ),
        subtotal,
        currency: "INR",
      },
    });
  } catch (error) {
    next(error);
  }
});

const addItemSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  budgetOverrideToken: z.string().uuid().optional(),
});

const budgetOverrideRequestSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
});

// Issue a single-use, operation-bound budget override without modifying defaultBudget.
// Intended only after the user explicitly chooses to proceed without changing their budget.
router.post("/items/budget-override", async (req, res, next) => {
  try {
    const secret = req.header("x-internal-api-secret");
    if (!secret || secret !== process.env.INTERNAL_API_SECRET) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: "Missing x-user-id header" });
    }

    const parsed = budgetOverrideRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid request",
        details: parsed.error.flatten(),
      });
    }

    const { dishId, quantity } = parsed.data;
    const [user, cart, dish] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      prisma.cart.findUnique({ where: { userId }, include: { items: true } }),
      prisma.dish.findUnique({ where: { id: dishId }, include: { restaurant: true } }),
    ]);

    if (!user) return res.status(404).json({ error: "User not found" });
    if (!cart) return res.status(404).json({ error: "Cart not found. Create a cart first." });
    if (!dish) return res.status(404).json({ error: "Dish not found" });

    if (!dish.restaurant.isOpen) {
      return res.status(409).json({ error: "This restaurant is currently closed" });
    }

    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
      return res.status(409).json({
        error: "Your cart already contains dishes from another restaurant",
        currentRestaurantId: cart.restaurantId,
        requestedRestaurantId: dish.restaurantId,
      });
    }

    const vegCheck = validateDishVegetarianStatus(dish, user.diet);
    if (!vegCheck.safe) return res.status(vegCheck.statusCode).json(vegCheck.body);

    const jainCheck = validateDishJainStatus(dish, user.diet);
    if (!jainCheck.safe) return res.status(jainCheck.statusCode).json(jainCheck.body);

    const veganCheck = validateDishVeganStatus(dish, user.diet);
    if (!veganCheck.safe) return res.status(veganCheck.statusCode).json(veganCheck.body);

    const normalizedProfile = getNormalizedUserAllergens(user.allergens);
    if (!normalizedProfile.success) {
      return res.status(409).json({
        error:
          "Your saved allergy profile contains unsupported allergen values. Please update your profile.",
      });
    }

    const allergyCheck = validateDishAllergens(dish, normalizedProfile.allergens);
    if (!allergyCheck.safe) {
      return res.status(allergyCheck.statusCode).json(allergyCheck.body);
    }

    const existingItem = cart.items.find((item) => item.dishId === dish.id);
    const currentSubtotal = cart.items.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );
    const projectedSubtotal =
      currentSubtotal +
      quantity * (existingItem ? existingItem.unitPrice : dish.price);

    if (projectedSubtotal <= user.defaultBudget) {
      return res.status(400).json({
        error: "Projected subtotal is already within your saved budget",
        budget: user.defaultBudget,
        projectedSubtotal,
      });
    }

    const override = issueBudgetOverride({
      userId,
      dishId,
      quantity,
      cartVersion: cart.version,
      projectedSubtotal,
    });

    return res.status(201).json({
      budgetOverrideToken: override.token,
      expiresAt: new Date(override.expiresAt).toISOString(),
      budget: user.defaultBudget,
      projectedSubtotal,
      dishId,
      quantity,
      cartVersion: cart.version,
    });
  } catch (error) {
    next(error);
  }
});

// Add a dish to the user's cart.
router.post("/items", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const parsed = addItemSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid request",
        details: parsed.error.flatten(),
      });
    }

    const { dishId, quantity, budgetOverrideToken } = parsed.data;

    // Fetch user, cart and dish.
    const [user, cart, dish] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
      }),
      prisma.cart.findUnique({
        where: { userId },
        include: { items: true },
      }),
      prisma.dish.findUnique({
        where: { id: dishId },
        include: { restaurant: true },
      }),
    ]);

    if (!user) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    if (!cart) {
      return res.status(404).json({
        error: "Cart not found. Create a cart first.",
      });
    }

    if (!dish) {
      return res.status(404).json({
        error: "Dish not found",
      });
    }

    // Never accept orders from closed restaurants.
    if (!dish.restaurant.isOpen) {
      return res.status(409).json({
        error: "This restaurant is currently closed",
      });
    }

    // A cart can contain dishes from only one restaurant.
    if (
      cart.restaurantId &&
      cart.restaurantId !== dish.restaurantId
    ) {
      return res.status(409).json({
        error:
          "Your cart already contains dishes from another restaurant",
        currentRestaurantId: cart.restaurantId,
        requestedRestaurantId: dish.restaurantId,
      });
    }

    // Enforce vegetarian preference.
    const vegCheck = validateDishVegetarianStatus(dish, user.diet);
    if (!vegCheck.safe) {
      return res.status(vegCheck.statusCode).json(vegCheck.body);
    }

    const jainCheck = validateDishJainStatus(dish, user.diet);
    if (!jainCheck.safe) {
      return res.status(jainCheck.statusCode).json(jainCheck.body);
    }

    // Enforce vegan classification.
    const veganCheck = validateDishVeganStatus(dish, user.diet);
    if (!veganCheck.safe) {
      return res.status(veganCheck.statusCode).json(veganCheck.body);
    }

    // Normalize and validate registered allergies.
    const normalizedProfile = getNormalizedUserAllergens(
      user.allergens
    );

    if (!normalizedProfile.success) {
      return res.status(409).json({
        error:
          "Your saved allergy profile contains unsupported allergen values. Please update your profile.",
      });
    }

    // Enforce allergen verification and allergen matching.
    const allergyCheck = validateDishAllergens(
      dish,
      normalizedProfile.allergens
    );

    if (!allergyCheck.safe) {
      return res.status(allergyCheck.statusCode).json(
        allergyCheck.body
      );
    }

    // Calculate the projected cart subtotal.
    const existingItem = cart.items.find(
      (item) => item.dishId === dish.id
    );

    const currentSubtotal = cart.items.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    );

    const projectedSubtotal =
      currentSubtotal +
      quantity * (existingItem ? existingItem.unitPrice : dish.price);

    let budgetOverrideApplied = false;
    if (projectedSubtotal > user.defaultBudget) {
      if (!budgetOverrideToken) {
        return res.status(422).json({
          error: "Adding this dish exceeds your default budget",
          budget: user.defaultBudget,
          projectedSubtotal,
        });
      }

      const overrideResult = consumeBudgetOverride({
        token: budgetOverrideToken,
        userId,
        dishId,
        quantity,
        cartVersion: cart.version,
        projectedSubtotal,
      });

      if (!overrideResult.allowed) {
        return res.status(403).json({
          error:
            "Budget override rejected. A valid, unused, unexpired override bound to this exact cart operation and amount is required.",
          reason: overrideResult.reason,
        });
      }

      budgetOverrideApplied = true;
    }

    // Update the item and cart atomically.
    const updatedCart = await prisma.$transaction(async (tx) => {
      await tx.cartItem.upsert({
        where: {
          cartId_dishId: {
            cartId: cart.id,
            dishId: dish.id,
          },
        },
        update: {
          quantity: { increment: quantity },
        },
        create: {
          cartId: cart.id,
          dishId: dish.id,
          quantity,
          unitPrice: dish.price,
        },
      });

      return tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: dish.restaurantId,
          version: { increment: 1 },
        },
        include: {
          items: {
            include: { dish: true },
          },
          restaurant: true,
        },
      });
    });

    const subtotal = updatedCart.items.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    );

    if (budgetOverrideApplied) {
      authorizeOverBudgetCart({
        userId,
        cartId: updatedCart.id,
        cartVersion: updatedCart.version,
        totalAmount: subtotal,
      });
    }

    return res.status(200).json({
      message: "Dish added to cart",
      ...(budgetOverrideApplied
        ? {
            budgetOverrideApplied: true,
            budget: user.defaultBudget,
          }
        : {}),
      cart: updatedCart,
      summary: {
        itemCount: updatedCart.items.reduce(
          (sum, item) => sum + item.quantity,
          0
        ),
        subtotal,
        currency: "INR",
        version: updatedCart.version,
      },
    });
  } catch (error) {
    next(error);
  }
});

const updateQuantitySchema = z.object({
  quantity: z.number().int().min(1).max(20),
});

// Update the quantity of an existing cart item.
router.patch("/items/:itemId", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const parsed = updateQuantitySchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid quantity",
        details: parsed.error.flatten(),
      });
    }

    const { quantity } = parsed.data;
    const { itemId } = req.params;

    const [user, item] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
      }),
      prisma.cartItem.findFirst({
        where: {
          id: itemId,
          cart: { userId },
        },
        include: {
          dish: true,
          cart: {
            include: {
              items: true,
            },
          },
        },
      }),
    ]);

    if (!user) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    if (!item) {
      return res.status(404).json({
        error: "Cart item not found",
      });
    }

    // Normalize and validate registered allergies.
    const normalizedProfile = getNormalizedUserAllergens(
      user.allergens
    );

    if (!normalizedProfile.success) {
      return res.status(409).json({
        error:
          "Your saved allergy profile contains unsupported allergen values. Please update your profile.",
      });
    }

    // Revalidate allergy safety when changing quantity.
    const allergyCheck = validateDishAllergens(
      item.dish,
      normalizedProfile.allergens
    );

    if (!allergyCheck.safe) {
      return res.status(allergyCheck.statusCode).json(
        allergyCheck.body
      );
    }

    // Enforce vegetarian preference.
    const vegCheck = validateDishVegetarianStatus(item.dish, user.diet);
    if (!vegCheck.safe) {
      return res.status(vegCheck.statusCode).json(vegCheck.body);
    }

    const jainCheck = validateDishJainStatus(item.dish, user.diet);
    if (!jainCheck.safe) {
      return res.status(jainCheck.statusCode).json(jainCheck.body);
    }

    // Enforce vegan classification.
    const veganCheck = validateDishVeganStatus(item.dish, user.diet);
    if (!veganCheck.safe) {
      return res.status(veganCheck.statusCode).json(veganCheck.body);
    }

    const currentSubtotal = item.cart.items.reduce(
      (sum, current) =>
        sum + current.unitPrice * current.quantity,
      0
    );

    const projectedSubtotal =
      currentSubtotal +
      item.unitPrice * (quantity - item.quantity);

    if (projectedSubtotal > user.defaultBudget) {
      return res.status(422).json({
        error: "Updated quantity exceeds your default budget",
        budget: user.defaultBudget,
        projectedSubtotal,
      });
    }

    const updatedCart = await prisma.$transaction(async (tx) => {
      await tx.cartItem.update({
        where: { id: itemId },
        data: { quantity },
      });

      return tx.cart.update({
        where: { id: item.cartId },
        data: {
          version: { increment: 1 },
        },
        include: {
          items: {
            include: { dish: true },
          },
          restaurant: true,
        },
      });
    });

    const subtotal = updatedCart.items.reduce(
      (sum, current) =>
        sum + current.unitPrice * current.quantity,
      0
    );

    return res.json({
      message: "Cart item quantity updated",
      cart: updatedCart,
      summary: {
        itemCount: updatedCart.items.reduce(
          (sum, current) => sum + current.quantity,
          0
        ),
        subtotal,
        currency: "INR",
        version: updatedCart.version,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Remove an item from the user's cart.
router.delete("/items/:itemId", async (req, res, next) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "Missing x-user-id header",
      });
    }

    const item = await prisma.cartItem.findFirst({
      where: {
        id: req.params.itemId,
        cart: { userId },
      },
    });

    if (!item) {
      return res.status(404).json({
        error: "Cart item not found",
      });
    }

    const updatedCart = await prisma.$transaction(async (tx) => {
      await tx.cartItem.delete({
        where: { id: item.id },
      });

      return tx.cart.update({
        where: { id: item.cartId },
        data: {
          version: { increment: 1 },
        },
        include: {
          items: {
            include: { dish: true },
          },
          restaurant: true,
        },
      });
    });

    // Clear restaurant association when the cart becomes empty.
    const finalCart =
      updatedCart.items.length === 0
        ? await prisma.cart.update({
            where: { id: updatedCart.id },
            data: { restaurantId: null },
            include: {
              items: {
                include: { dish: true },
              },
              restaurant: true,
            },
          })
        : updatedCart;

    const subtotal = finalCart.items.reduce(
      (sum, current) =>
        sum + current.unitPrice * current.quantity,
      0
    );

    return res.json({
      message: "Cart item removed",
      cart: finalCart,
      summary: {
        itemCount: finalCart.items.reduce(
          (sum, current) => sum + current.quantity,
          0
        ),
        subtotal,
        currency: "INR",
        version: finalCart.version,
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;


import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { normalizeAllergens, validateDishAllergens } from "../lib/allergens.js";
const router = Router();

const menuQuery = z.object({
  vegType: z.enum(["veg", "egg", "nonveg"]).optional(),
  jainFriendly: z.enum(["true", "false"]).optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  maxSpice: z.coerce.number().int().min(1).max(5).optional(),
  excludeAllergens: z.string().optional(),
});

router.get("/:restaurantId/menu", async (req, res, next) => {
  try {
    const parsed = menuQuery.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid menu filters",
        details: parsed.error.flatten(),
      });
    }

    const restaurantId = req.params.restaurantId;

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
    });

    if (!restaurant) {
      return res.status(404).json({
        error: "Restaurant not found",
      });
    }

    const {
      vegType,
      jainFriendly,
      maxPrice,
      maxSpice,
      excludeAllergens,
    } = parsed.data;

    let queryAllergens: string[];

    try {
      queryAllergens = excludeAllergens
        ? normalizeAllergens(excludeAllergens.split(","))
        : [];
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Invalid allergen",
      });
    }

    // Always enforce the authenticated user's saved allergen restrictions,
    // even if a caller omits or weakens excludeAllergens.
    let profileAllergens: string[] = [];
    const userId = req.header("x-user-id");
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { allergens: true },
      });
      if (user && user.allergens.length > 0) {
        try {
          profileAllergens = normalizeAllergens(user.allergens);
        } catch {
          return res.status(409).json({
            error:
              "Your saved allergy profile contains unsupported allergen values. Please update your profile.",
          });
        }
      }
    }

    const blockedAllergens = [...new Set([...profileAllergens, ...queryAllergens])];

    const candidateDishes = await prisma.dish.findMany({
      where: {
        restaurantId,
        ...(vegType && { vegType }),
        ...(jainFriendly !== undefined && {
          jainFriendly: jainFriendly === "true",
        }),
        ...(maxPrice !== undefined && {
          price: { lte: maxPrice },
        }),
        ...(maxSpice !== undefined && {
          spiceLevel: { lte: maxSpice },
        }),
        ...(blockedAllergens.length > 0 && {
          allergenInfoStatus: "VERIFIED",
        }),
        ...(blockedAllergens.length > 0 && {
          NOT: {
            allergens: {
              hasSome: blockedAllergens,
            },
          },
        }),
      },
      orderBy: [
        { rating: "desc" },
        { price: "asc" },
      ],
    });

    // Re-check canonicalized allergen aliases and VERIFIED status in application
    // logic so non-canonical dish records (e.g. "milk", "peanuts", "nuts") never leak.
    const dishes = blockedAllergens.length > 0
      ? candidateDishes.filter((dish) =>
          validateDishAllergens(dish, blockedAllergens).safe,
        )
      : candidateDishes;

    return res.json({
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        isOpen: restaurant.isOpen,
      },
      ...(blockedAllergens.length > 0
        ? { enforcedExcludeAllergens: blockedAllergens }
        : {}),
      count: dishes.length,
      dishes,
    });
  } catch (error) {
    next(error);
  }
});

export default router;

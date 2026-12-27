
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";

const router = Router();

const restaurantQuery = z.object({
  city: z.string().min(1).optional(),
  cuisine: z.string().min(1).optional(),
  isOpen: z.enum(["true", "false"]).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  vegetarianOnly: z.enum(["true", "false"]).optional(),
});
router.get("/", async (req, res, next) => {
  try {
    const parsed = restaurantQuery.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid search parameters",
        details: parsed.error.flatten(),
      });
    }

    const {
  city,
  cuisine,
  isOpen,
  minRating,
  vegetarianOnly,
} = parsed.data;

    const restaurants = await prisma.restaurant.findMany({
      where: {
  ...(city && {
    city: { equals: city, mode: "insensitive" },
  }),
  ...(cuisine && {
    cuisine: { contains: cuisine, mode: "insensitive" },
  }),
  ...(isOpen !== undefined && {
    isOpen: isOpen === "true",
  }),
  ...(minRating !== undefined && {
    rating: { gte: minRating },
  }),
  ...(vegetarianOnly === "true" && {
    dishes: {
      some: {
        vegType: "veg",
      },
    },
  }),
},
      
      orderBy: [
        { rating: "desc" },
        { name: "asc" },
      ],
      take: 50,
    });

    return res.json({
      count: restaurants.length,
      restaurants,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:restaurantId", async (req, res, next) => {
  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: req.params.restaurantId },
    });

    if (!restaurant) {
      return res.status(404).json({
        error: "Restaurant not found",
      });
    }

    return res.json({ restaurant });
  } catch (error) {
    next(error);
  }
});

export default router;


import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { normalizeAllergens } from "../lib/allergens.js";

const router = Router();

const profileSchema = z.object({
  diet: z.enum(["veg", "egg", "nonveg", "vegan", "jain", "unspecified"]).optional(),
  allergens: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  addressLat: z.number().min(-90).max(90).nullable().optional(),
  addressLng: z.number().min(-180).max(180).nullable().optional(),
  defaultBudget: z.number().int().min(1).max(100000).optional(),
}).strict();

router.get("/", async (req, res, next) => {
  try {
    const secret = req.headers["x-internal-api-secret"];

if (
  typeof secret !== "string" ||
  secret !== process.env.INTERNAL_API_SECRET
) {
  return res.status(401).json({ error: "Unauthorized" });
}
    const userId = req.headers["x-user-id"];

    if (typeof userId !== "string") {
      return res.status(400).json({ error: "Missing user ID" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        diet: true,
        allergens: true,
        city: true,
        address: true,
        addressLat: true,
        addressLng: true,
        defaultBudget: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.json({ profile: user });
  } catch (error) {
    next(error);
  }
});

router.patch("/", async (req, res, next) => {
  try {
    const secret = req.headers["x-internal-api-secret"];

    if (
      typeof secret !== "string" ||
      secret !== process.env.INTERNAL_API_SECRET
    ) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const userId = req.headers["x-user-id"];

    if (typeof userId !== "string") {
      return res.status(400).json({ error: "Missing user ID" });
    }

    const parsed = profileSchema.safeParse(req.body);

    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      return res.status(400).json({
        error: "Invalid or empty profile update",
        details: parsed.success ? undefined : parsed.error.flatten(),
      });
    }

    let updateData = parsed.data;
    if (parsed.data.allergens !== undefined) {
      try {
        updateData = {
          ...parsed.data,
          allergens: normalizeAllergens(parsed.data.allergens),
        };
      } catch (error) {
        return res.status(400).json({
          error: error instanceof Error ? error.message : "Invalid allergen value",
        });
      }
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        diet: true,
        allergens: true,
        city: true,
        address: true,
        addressLat: true,
        addressLng: true,
        defaultBudget: true,
      },
    });

    return res.json({ profile: user });
  } catch (error) {
    next(error);
  }
});

export default router;

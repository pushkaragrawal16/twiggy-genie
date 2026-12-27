import express from "express";
import { z } from "zod";

import restaurantRoutes from "./routes/restaurants.js";
import dishRoutes from "./routes/dishes.js";
import cartRoutes from "./routes/cart.js";
import orderRoutes from "./routes/orders.js";
import profileRoutes from "./routes/profile.js";
import { prisma } from "./lib/prisma.js";

const app = express();

app.use(express.json({ limit: "100kb" }));

app.use("/api/profile", profileRoutes);

const provisionUserSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
});

app.post("/internal/users", async (req, res) => {
  const secret = req.headers["x-internal-api-secret"];

  if (
    typeof secret !== "string" ||
    secret !== process.env.INTERNAL_API_SECRET
  ) {
    return res.status(401).json({
      error: "Unauthorized",
    });
  }

  const parsed = provisionUserSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid user ID",
    });
  }

  try {
    const user = await prisma.user.upsert({
      where: {
        id: parsed.data.id,
      },
      update: {},
      create: {
        id: parsed.data.id,
        diet: "unspecified",
        allergens: [],
        city: "Bengaluru",
        address: null,
        defaultBudget: 500,
      },
      select: {
        id: true,
        diet: true,
        allergens: true,
        city: true,
        address: true,
        defaultBudget: true,
      },
    });

    return res.status(201).json(user);
  } catch (error) {
    console.error("User provisioning failed:", error);

    return res.status(500).json({
      error: "Could not provision user",
    });
  }
});

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    return res.json({
      status: "healthy",
      service: "twiggy-commerce-api",
      database: "connected",
    });
  } catch {
    return res.status(503).json({
      status: "unhealthy",
      database: "disconnected",
    });
  }
});

app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/restaurants", restaurantRoutes);
app.use("/api/restaurants", dishRoutes);

app.use((_req, res) => {
  res.status(404).json({
    error: "Route not found",
  });
});

app.use((
  error: unknown,
  _req: express.Request,
  res: express.Response,
  _next: express.NextFunction
) => {
  console.error("API error:", error);

  return res.status(500).json({
    error: "Internal server error",
  });
});

export default app;

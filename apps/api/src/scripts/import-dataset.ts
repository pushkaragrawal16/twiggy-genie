
import "dotenv/config";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../../generated/prisma/client.js";

interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface DishRecord {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

const datasetPath = path.resolve(
  process.cwd(),
  "dataset/twiggy_genie_v1"
);

async function loadJSON<T>(filename: string): Promise<T> {
  const file = await readFile(
    path.join(datasetPath, filename),
    "utf-8"
  );

  return JSON.parse(file) as T;
}

async function main() {
  console.log("Starting Twiggy Genie dataset import...");

  const restaurants =
    await loadJSON<RestaurantRecord[]>("restaurants.json");

  const dishes =
    await loadJSON<DishRecord[]>("dishes.json");

  // Basic integrity checks
  if (restaurants.length !== 120) {
    throw new Error(`Expected 120 restaurants, got ${restaurants.length}`);
  }

  if (dishes.length !== 3000) {
    throw new Error(`Expected 3000 dishes, got ${dishes.length}`);
  }

  const restaurantIds = new Set(restaurants.map(r => r.id));

  if (restaurantIds.size !== restaurants.length) {
    throw new Error("Duplicate restaurant IDs detected");
  }

  if (new Set(dishes.map(d => d.id)).size !== dishes.length) {
    throw new Error("Duplicate dish IDs detected");
  }

  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(
        `Dish ${dish.id} references unknown restaurant ${dish.restaurant_id}`
      );
    }

    if (!Array.isArray(dish.allergens)) {
      throw new Error(`Invalid allergens for ${dish.id}`);
    }
  }

  console.log("Dataset integrity checks passed.");

  // Import restaurants in batches
  for (let i = 0; i < restaurants.length; i += 50) {
    const batch = restaurants.slice(i, i + 50);

    await prisma.restaurant.createMany({
      data: batch.map(r => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      })),
      skipDuplicates: true,
    });

    console.log(
      `Restaurants processed: ${Math.min(i + 50, restaurants.length)}/${restaurants.length}`
    );
  }

  // Import dishes in batches
  for (let i = 0; i < dishes.length; i += 250) {
    const batch = dishes.slice(i, i + 250);

    await prisma.dish.createMany({
      data: batch.map(d => ({
        id: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      })),
      skipDuplicates: true,
    });

    console.log(
      `Dishes processed: ${Math.min(i + 250, dishes.length)}/${dishes.length}`
    );
  }

  // Verify final database counts
  const [restaurantCount, dishCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
  ]);

  console.log("\nImport verification:");
  console.log("Restaurants:", restaurantCount);
  console.log("Dishes:", dishCount);

  if (restaurantCount < 120 || dishCount < 3000) {
    throw new Error("Dataset import incomplete");
  }

  console.log("\nTwiggy Genie dataset import successful!");
}

main()
  .catch(error => {
    console.error("Dataset import failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

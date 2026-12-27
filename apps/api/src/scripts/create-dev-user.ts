
import { prisma } from "../lib/prisma.js";

async function main() {
  const user = await prisma.user.upsert({
    where: {
      id: "demo-user",
    },
   update: {
  defaultBudget: 2000,
},
    create: {
      id: "demo-user",
      email: "demo@twiggy.local",
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      address: "IIIT Bangalore",
      defaultBudget: 2000,
    },
  });

  console.log("Development user ready:");
  console.log({
    id: user.id,
    diet: user.diet,
    allergens: user.allergens,
    city: user.city,
  });
}

main()
  .catch((error) => {
    console.error("Failed to create development user:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

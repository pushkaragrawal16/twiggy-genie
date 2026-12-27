import dotenv from "dotenv";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../../generated/prisma/client.js";

const envPath = resolve(process.cwd(), "../../.env");
if (process.env.NODE_ENV !== "production") {
  const result = dotenv.config({ path: envPath });

  if (result.error && (result.error as NodeJS.ErrnoException).code !== "ENOENT") {
    throw result.error;
  }
}

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    process.env.NODE_ENV === "production"
      ? "DATABASE_URL environment variable is required."
      : `DATABASE_URL missing. Checked: ${envPath}`
  );
}

const adapter = new PrismaPg({ connectionString });

export const prisma = new PrismaClient({ adapter });

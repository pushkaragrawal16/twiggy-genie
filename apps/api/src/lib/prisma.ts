import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../../generated/prisma/client.js";

const envPath = fileURLToPath(new URL("../../../../.env", import.meta.url));
const result = dotenv.config({ path: envPath });

if (result.error) {
  throw result.error;
}

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(`DATABASE_URL missing. Checked: ${envPath}`);
}

const adapter = new PrismaPg({ connectionString });

export const prisma = new PrismaClient({ adapter });

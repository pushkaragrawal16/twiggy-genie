import dotenv from "dotenv";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../../generated/prisma/client.js";

const envPath = resolve(process.cwd(), "../../.env");
const result = dotenv.config({ path: envPath });

if (result.error && !process.env.DATABASE_URL) {
  throw result.error;
}

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(`DATABASE_URL missing. Checked: ${envPath}`);
}

const adapter = new PrismaPg({ connectionString });

export const prisma = new PrismaClient({ adapter });

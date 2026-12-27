-- CreateEnum
CREATE TYPE "VeganStatus" AS ENUM ('UNKNOWN', 'VERIFIED_VEGAN', 'NOT_VEGAN');

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN     "veganStatus" "VeganStatus" NOT NULL DEFAULT 'UNKNOWN';

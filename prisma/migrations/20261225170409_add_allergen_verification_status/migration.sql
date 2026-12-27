-- CreateEnum
CREATE TYPE "AllergenInfoStatus" AS ENUM ('UNKNOWN', 'VERIFIED');

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN     "allergenInfoStatus" "AllergenInfoStatus" NOT NULL DEFAULT 'UNKNOWN';

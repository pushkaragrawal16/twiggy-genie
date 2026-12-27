-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "processingUntil" TIMESTAMP(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

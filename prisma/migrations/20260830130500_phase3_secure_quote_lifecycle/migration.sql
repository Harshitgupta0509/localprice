-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'INVALIDATED');

-- Add lifecycle columns without breaking existing Phase 1/2 quotes.
ALTER TABLE "Quote"
ADD COLUMN "publicId" VARCHAR(64),
ADD COLUMN "status" "QuoteStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "invalidatedAt" TIMESTAMP(3);

-- Existing internal IDs are UUIDs. Their non-sequential entropy is retained while
-- introducing the public quote_ namespace used by the API.
UPDATE "Quote"
SET "publicId" = 'quote_' || replace("id"::text, '-', '')
WHERE "publicId" IS NULL;

ALTER TABLE "Quote"
ALTER COLUMN "publicId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Quote_publicId_key" ON "Quote"("publicId");

-- CreateIndex
CREATE INDEX "Quote_status_idx" ON "Quote"("status");

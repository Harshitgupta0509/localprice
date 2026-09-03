-- CreateEnum
CREATE TYPE "ApiMode" AS ENUM ('TEST', 'LIVE');

-- CreateEnum
CREATE TYPE "ApiKeyStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateTable
CREATE TABLE "Organization" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "pricingConfig" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiKey" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "keyPrefix" VARCHAR(40) NOT NULL,
    "secretHash" VARCHAR(128) NOT NULL,
    "secretSalt" VARCHAR(64) NOT NULL,
    "mode" "ApiMode" NOT NULL,
    "status" "ApiKeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- Add nullable ownership columns before backfilling historical quotes.
ALTER TABLE "Quote"
ADD COLUMN "projectId" UUID,
ADD COLUMN "apiMode" "ApiMode";

-- Preserve Phase 1-3 quotes under a non-credentialed legacy project.
INSERT INTO "Organization" ("id", "name", "createdAt", "updatedAt")
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'LocalPrice Legacy Data',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
);

INSERT INTO "Project" ("id", "organizationId", "name", "createdAt", "updatedAt")
VALUES (
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    'Pre-Phase-4 Quotes',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
);

UPDATE "Quote"
SET
    "projectId" = '00000000-0000-4000-8000-000000000002',
    "apiMode" = 'TEST'
WHERE "projectId" IS NULL OR "apiMode" IS NULL;

ALTER TABLE "Quote"
ALTER COLUMN "projectId" SET NOT NULL,
ALTER COLUMN "apiMode" SET NOT NULL;

-- CreateIndex
CREATE INDEX "Project_organizationId_idx" ON "Project"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ApiKey_keyPrefix_key" ON "ApiKey"("keyPrefix");

-- CreateIndex
CREATE INDEX "ApiKey_projectId_idx" ON "ApiKey"("projectId");

-- CreateIndex
CREATE INDEX "Quote_projectId_apiMode_idx" ON "Quote"("projectId", "apiMode");

-- AddForeignKey
ALTER TABLE "Project"
ADD CONSTRAINT "Project_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiKey"
ADD CONSTRAINT "ApiKey_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote"
ADD CONSTRAINT "Quote_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "LiveAccessStatus" AS ENUM ('NOT_REQUESTED', 'REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "liveStatus" "LiveAccessStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
ADD COLUMN "liveRequest" JSONB,
ADD COLUMN "liveRequestedAt" TIMESTAMP(3),
ADD COLUMN "liveDecidedAt" TIMESTAMP(3),
ADD COLUMN "liveDecisionNote" VARCHAR(500),
ADD COLUMN "requireBuyerCountry" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ApiKey" ADD COLUMN "label" VARCHAR(80),
ADD COLUMN "allowedIps" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN "buyerCountry" VARCHAR(2);

-- CreateIndex
CREATE INDEX "Project_liveStatus_idx" ON "Project"("liveStatus");

-- Projects that already use LIVE keys keep working: treat them as approved.
UPDATE "Project" p SET "liveStatus" = 'APPROVED', "liveDecidedAt" = CURRENT_TIMESTAMP, "liveDecisionNote" = 'Approved automatically: LIVE keys existed before LIVE review'
WHERE EXISTS (SELECT 1 FROM "ApiKey" k WHERE k."projectId" = p."id" AND k."mode" = 'LIVE' AND k."status" = 'ACTIVE');

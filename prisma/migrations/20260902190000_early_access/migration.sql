-- CreateEnum
CREATE TYPE "AccessStatus" AS ENUM ('PENDING', 'APPROVED', 'DISABLED', 'REVOKED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "accessStatus" "AccessStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "monthlyRequestLimit" INTEGER NOT NULL DEFAULT 10000;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "monthlyRequestLimit" INTEGER NOT NULL DEFAULT 10000;
ALTER TABLE "Project" ADD COLUMN "disabledByAdmin" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "firstVerifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "QuotaPeriod" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scopeKey" VARCHAR(64) NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "QuotaPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "apiMode" "ApiMode" NOT NULL,
    "endpoint" VARCHAR(64) NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessOperation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "operation" VARCHAR(32) NOT NULL,
    "apiMode" "ApiMode" NOT NULL,
    "pricingMode" "PricingMode" NOT NULL,
    "sourceCurrency" VARCHAR(3) NOT NULL,
    "productType" VARCHAR(100),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestMetricDaily" (
    "bucketKey" VARCHAR(64) NOT NULL,
    "date" DATE NOT NULL,
    "organizationId" UUID,
    "projectId" UUID,
    "apiMode" VARCHAR(8) NOT NULL,
    "operation" VARCHAR(32) NOT NULL,
    "outcome" VARCHAR(32) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "latencyMsSum" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "RequestMetricDaily_pkey" PRIMARY KEY ("bucketKey")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "rating" VARCHAR(24) NOT NULL,
    "comment" VARCHAR(2000),
    "projectId" UUID,
    "quoteId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessAudit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "operator" VARCHAR(120) NOT NULL,
    "metadata" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuotaPeriod_periodEnd_idx" ON "QuotaPeriod"("periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "QuotaPeriod_organizationId_scopeKey_periodStart_key" ON "QuotaPeriod"("organizationId", "scopeKey", "periodStart");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_createdAt_idx" ON "IdempotencyRecord"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_projectId_apiMode_endpoint_keyHash_key" ON "IdempotencyRecord"("projectId", "apiMode", "endpoint", "keyHash");

-- CreateIndex
CREATE INDEX "BusinessOperation_projectId_createdAt_idx" ON "BusinessOperation"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessOperation_quoteId_operation_idx" ON "BusinessOperation"("quoteId", "operation");

-- CreateIndex
CREATE INDEX "BusinessOperation_createdAt_idx" ON "BusinessOperation"("createdAt");

-- CreateIndex
CREATE INDEX "RequestMetricDaily_organizationId_date_idx" ON "RequestMetricDaily"("organizationId", "date");

-- CreateIndex
CREATE INDEX "RequestMetricDaily_projectId_date_idx" ON "RequestMetricDaily"("projectId", "date");

-- CreateIndex
CREATE INDEX "RequestMetricDaily_date_idx" ON "RequestMetricDaily"("date");

-- CreateIndex
CREATE INDEX "Feedback_organizationId_createdAt_idx" ON "Feedback"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AccessAudit_organizationId_createdAt_idx" ON "AccessAudit"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "QuotaPeriod" ADD CONSTRAINT "QuotaPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessOperation" ADD CONSTRAINT "BusinessOperation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessOperation" ADD CONSTRAINT "BusinessOperation_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Organization" ADD CONSTRAINT "organization_quota_nonnegative" CHECK ("monthlyRequestLimit" >= 0 AND "monthlyRequestLimit" <= 10000000);
ALTER TABLE "Project" ADD CONSTRAINT "project_quota_nonnegative" CHECK ("monthlyRequestLimit" >= 0 AND "monthlyRequestLimit" <= 10000000);
ALTER TABLE "QuotaPeriod" ADD CONSTRAINT "quota_used_nonnegative" CHECK ("used" >= 0);

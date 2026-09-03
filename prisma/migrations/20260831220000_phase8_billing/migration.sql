CREATE TYPE "SubscriptionPlan" AS ENUM ('SANDBOX', 'STARTER', 'GROWTH', 'BUSINESS', 'ENTERPRISE');
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'INCOMPLETE');
CREATE TYPE "BillingProvider" AS ENUM ('STRIPE', 'MANUAL');
CREATE TYPE "BillingUsageMode" AS ENUM ('TEST', 'LIVE');

CREATE TABLE "Subscription" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "plan" "SubscriptionPlan" NOT NULL DEFAULT 'SANDBOX',
  "scheduledPlan" "SubscriptionPlan",
  "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
  "billingProvider" "BillingProvider" NOT NULL DEFAULT 'MANUAL',
  "providerCustomerId" VARCHAR(255),
  "providerSubscriptionId" VARCHAR(255),
  "currentPeriodStart" TIMESTAMP(3) NOT NULL,
  "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
  "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  "overageEnabled" BOOLEAN NOT NULL DEFAULT false,
  "customIncludedRequests" INTEGER,
  "pastDueSince" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BillingUsagePeriod" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "subscriptionId" UUID,
  "mode" "BillingUsageMode" NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "includedRequests" INTEGER NOT NULL,
  "consumedRequests" INTEGER NOT NULL DEFAULT 0,
  "reservedRequests" INTEGER NOT NULL DEFAULT 0,
  "overageRequests" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BillingUsagePeriod_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcessedBillingEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" "BillingProvider" NOT NULL,
  "providerEventId" VARCHAR(255) NOT NULL,
  "eventType" VARCHAR(160) NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcessedBillingEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Subscription_organizationId_key" ON "Subscription"("organizationId");
CREATE UNIQUE INDEX "Subscription_providerCustomerId_key" ON "Subscription"("providerCustomerId");
CREATE UNIQUE INDEX "Subscription_providerSubscriptionId_key" ON "Subscription"("providerSubscriptionId");
CREATE INDEX "Subscription_status_currentPeriodEnd_idx" ON "Subscription"("status", "currentPeriodEnd");
CREATE UNIQUE INDEX "BillingUsagePeriod_organizationId_mode_periodStart_key" ON "BillingUsagePeriod"("organizationId", "mode", "periodStart");
CREATE INDEX "BillingUsagePeriod_organizationId_periodEnd_idx" ON "BillingUsagePeriod"("organizationId", "periodEnd");
CREATE INDEX "BillingUsagePeriod_subscriptionId_idx" ON "BillingUsagePeriod"("subscriptionId");
CREATE UNIQUE INDEX "ProcessedBillingEvent_providerEventId_key" ON "ProcessedBillingEvent"("providerEventId");

ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BillingUsagePeriod" ADD CONSTRAINT "BillingUsagePeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BillingUsagePeriod" ADD CONSTRAINT "BillingUsagePeriod_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Subscription" (
  "organizationId", "plan", "status", "billingProvider", "currentPeriodStart", "currentPeriodEnd", "overageEnabled", "updatedAt"
)
SELECT
  "id", 'SANDBOX', 'ACTIVE', 'MANUAL', date_trunc('month', CURRENT_TIMESTAMP),
  date_trunc('month', CURRENT_TIMESTAMP) + INTERVAL '1 month', false, CURRENT_TIMESTAMP
FROM "Organization";

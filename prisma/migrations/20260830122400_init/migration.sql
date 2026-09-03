-- CreateTable
CREATE TABLE "Quote" (
    "id" UUID NOT NULL,
    "sourceAmount" DECIMAL(20,4) NOT NULL,
    "sourceCurrency" VARCHAR(3) NOT NULL,
    "localizedAmount" DECIMAL(20,2) NOT NULL,
    "localizedCurrency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "targetMarket" VARCHAR(2) NOT NULL,
    "productType" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Quote_expiresAt_idx" ON "Quote"("expiresAt");

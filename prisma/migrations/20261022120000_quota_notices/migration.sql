-- Quota notices: each 80% / 100% notice is claimed once per scope and period.
ALTER TABLE "QuotaPeriod" ADD COLUMN "warningNotifiedAt" TIMESTAMP(3);
ALTER TABLE "QuotaPeriod" ADD COLUMN "exhaustedNotifiedAt" TIMESTAMP(3);

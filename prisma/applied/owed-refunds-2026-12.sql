-- Money owed back to students, kept out of MentorsMD's monthly share
-- (lib/owedRefunds.ts).
-- Run on BOTH schemas (public = live, preview = previews) BEFORE the code
-- goes live: SET LOCAL search_path TO public;  then again with preview.
-- Safe with the old code too. Nothing existing changes.

CREATE TABLE IF NOT EXISTS "OwedRefund" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "stripeRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "settledAt" TIMESTAMP(3),
  "settledById" TEXT,
  CONSTRAINT "OwedRefund_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "OwedRefund_key_key" ON "OwedRefund"("key");
CREATE INDEX IF NOT EXISTS "OwedRefund_settledAt_idx" ON "OwedRefund"("settledAt");
ALTER TABLE "OwedRefund" ENABLE ROW LEVEL SECURITY;

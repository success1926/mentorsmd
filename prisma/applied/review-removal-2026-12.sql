-- Remove Review (Dec 2026): an admin can take a review off the site and put it
-- back. The review is hidden, not deleted.
-- Run on BOTH schemas (public = live, preview = previews) BEFORE the code
-- goes live: SET LOCAL search_path TO public;  then again with preview.
-- Safe with the old code too. Nothing existing changes.

ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "removedAt" TIMESTAMP(3);
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "removedById" TEXT;
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "removedReason" TEXT;

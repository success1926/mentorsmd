-- One login, two sides (Dec 2026): the same person can have a student account
-- and a mentor account under one email (lib/sides.ts).
-- Run on BOTH schemas (public = live, preview = previews) BEFORE the code
-- goes live: SET LOCAL search_path TO public;  then again with preview.
-- Safe with the old code too. Nothing existing changes.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "linkedUserId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_linkedUserId_key" ON "User"("linkedUserId");
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_linkedUserId_fkey";
ALTER TABLE "User" ADD CONSTRAINT "User_linkedUserId_fkey" FOREIGN KEY ("linkedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One account of each kind per email...
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_role_key" ON "User"("email", "role");
-- ...and still only one account per email, unless the two are linked.
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_unlinked_key" ON "User"("email") WHERE "linkedUserId" IS NULL;
DROP INDEX IF EXISTS "User_email_key";

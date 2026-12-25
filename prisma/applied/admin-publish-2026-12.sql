-- Admin -> People -> Publish (Dec 2026): an admin can put a mentor on Browse
-- before every profile section is finished.
-- Run on BOTH schemas (public = live, preview = previews) BEFORE the code
-- goes live: SET LOCAL search_path TO public;  then again with preview.
-- Safe with the old code too. Nothing existing changes.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "publishedByAdminAt" TIMESTAMP(3);

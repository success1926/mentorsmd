-- MentorsMD: Writing Room (Nov 2026, lib/writing.ts).
--
-- Students write their essays on the site and share each one with mentors
-- they've booked; mentors comment, admins read everything, and a student
-- under 18 can let their parent read along.
--
-- Run it on Supabase in BOTH schemas, public (the live site) and preview
-- (Vercel previews), BEFORE the new code goes live. Everything here only
-- ADDS things (IF NOT EXISTS), so it's safe while the site is live and
-- safe to run twice. For the preview schema, run it after
-- SET LOCAL search_path TO preview; and then the GRANT/POLICY part at the end.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "writingParentView" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "HourEntry" ADD COLUMN IF NOT EXISTS "writingDocId" TEXT;
CREATE INDEX IF NOT EXISTS "HourEntry_writingDocId_idx" ON "HourEntry"("writingDocId");

CREATE TABLE IF NOT EXISTS "WritingDoc" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "folder" TEXT NOT NULL,
    "school" TEXT,
    "limitCount" INTEGER,
    "limitUnit" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFTING',
    "deletedAt" TIMESTAMP(3),
    "studentId" TEXT NOT NULL,

    CONSTRAINT "WritingDoc_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WritingDraft" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "html" TEXT NOT NULL DEFAULT '',
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "docId" TEXT NOT NULL,

    CONSTRAINT "WritingDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WritingShare" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "docId" TEXT NOT NULL,
    "mentorId" TEXT NOT NULL,

    CONSTRAINT "WritingShare_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WritingThread" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quote" TEXT NOT NULL,
    "anchor" INTEGER NOT NULL DEFAULT 0,
    "resolvedAt" TIMESTAMP(3),
    "docId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "resolvedById" TEXT,

    CONSTRAINT "WritingThread_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WritingReply" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "body" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,

    CONSTRAINT "WritingReply_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WritingRequest" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estMinutes" INTEGER NOT NULL,
    "note" TEXT,
    "remindedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "docId" TEXT NOT NULL,
    "mentorId" TEXT NOT NULL,

    CONSTRAINT "WritingRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WritingEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "docId" TEXT NOT NULL,
    "actorId" TEXT,

    CONSTRAINT "WritingEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "HourEntry_writingDocId_idx" ON "HourEntry"("writingDocId");

CREATE INDEX IF NOT EXISTS "WritingDoc_studentId_updatedAt_idx" ON "WritingDoc"("studentId", "updatedAt");

CREATE INDEX IF NOT EXISTS "WritingDraft_docId_idx" ON "WritingDraft"("docId");

CREATE INDEX IF NOT EXISTS "WritingShare_mentorId_idx" ON "WritingShare"("mentorId");

CREATE UNIQUE INDEX IF NOT EXISTS "WritingShare_docId_mentorId_key" ON "WritingShare"("docId", "mentorId");

CREATE INDEX IF NOT EXISTS "WritingThread_docId_createdAt_idx" ON "WritingThread"("docId", "createdAt");

CREATE INDEX IF NOT EXISTS "WritingReply_threadId_createdAt_idx" ON "WritingReply"("threadId", "createdAt");

CREATE INDEX IF NOT EXISTS "WritingRequest_mentorId_closedAt_idx" ON "WritingRequest"("mentorId", "closedAt");

CREATE INDEX IF NOT EXISTS "WritingRequest_docId_closedAt_idx" ON "WritingRequest"("docId", "closedAt");

CREATE INDEX IF NOT EXISTS "WritingEvent_docId_createdAt_idx" ON "WritingEvent"("docId", "createdAt");

CREATE INDEX IF NOT EXISTS "WritingEvent_createdAt_idx" ON "WritingEvent"("createdAt");

DO $$ BEGIN
  ALTER TABLE "HourEntry" ADD CONSTRAINT "HourEntry_writingDocId_fkey" FOREIGN KEY ("writingDocId") REFERENCES "WritingDoc"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingDoc" ADD CONSTRAINT "WritingDoc_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingDraft" ADD CONSTRAINT "WritingDraft_docId_fkey" FOREIGN KEY ("docId") REFERENCES "WritingDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingShare" ADD CONSTRAINT "WritingShare_docId_fkey" FOREIGN KEY ("docId") REFERENCES "WritingDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingShare" ADD CONSTRAINT "WritingShare_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingThread" ADD CONSTRAINT "WritingThread_docId_fkey" FOREIGN KEY ("docId") REFERENCES "WritingDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingThread" ADD CONSTRAINT "WritingThread_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingThread" ADD CONSTRAINT "WritingThread_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingReply" ADD CONSTRAINT "WritingReply_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "WritingThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingReply" ADD CONSTRAINT "WritingReply_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingRequest" ADD CONSTRAINT "WritingRequest_docId_fkey" FOREIGN KEY ("docId") REFERENCES "WritingDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingRequest" ADD CONSTRAINT "WritingRequest_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingEvent" ADD CONSTRAINT "WritingEvent_docId_fkey" FOREIGN KEY ("docId") REFERENCES "WritingDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "WritingEvent" ADD CONSTRAINT "WritingEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "WritingDoc" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingDraft" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingShare" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingThread" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingReply" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingEvent" ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------
-- Preview schema only: the site connects as mentorsmd_preview, which has
-- no bypassrls, so each new table needs access and the usual policy.
-- ----------------------------------------------------------------------
-- GRANT ALL ON preview."WritingDoc" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingDoc" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingDraft" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingDraft" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingShare" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingShare" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingThread" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingThread" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingReply" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingReply" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingRequest" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingRequest" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingEvent" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingEvent" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);

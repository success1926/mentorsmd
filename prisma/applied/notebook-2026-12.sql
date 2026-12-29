-- MentorsMD: the Notebook (Dec 2026, lib/writing.ts and lib/notebookPlan.ts).
--
-- The Writing Room becomes one student-owned Notebook: folders the student
-- makes, documents, sheets and essays, shared file by file with mentors.
-- What a package is for (Order.planServices) fills the Notebook in.
--
-- Run it on Supabase in BOTH schemas, public (the live site) and preview
-- (Vercel previews), BEFORE the new code goes live. It only ADDS things, so
-- it's safe while the old code is live and safe to run twice (old fixed
-- folders are copied into real ones only the first time). Start each run
-- with SET LOCAL search_path TO public; (or preview;), and for preview run
-- the GRANT/POLICY part at the end too.

CREATE TABLE IF NOT EXISTS "NotebookFolder" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "studentId" TEXT NOT NULL,
    "parentId" TEXT,
    "planMentorId" TEXT,
    CONSTRAINT "NotebookFolder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "NotebookFolder_studentId_idx" ON "NotebookFolder"("studentId");
CREATE INDEX IF NOT EXISTS "NotebookFolder_parentId_idx" ON "NotebookFolder"("parentId");

CREATE TABLE IF NOT EXISTS "WritingSave" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "html" TEXT NOT NULL DEFAULT '',
    "sheet" JSONB,
    "draftId" TEXT NOT NULL,
    "byId" TEXT,
    CONSTRAINT "WritingSave_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WritingSave_draftId_createdAt_idx" ON "WritingSave"("draftId", "createdAt");
CREATE INDEX IF NOT EXISTS "WritingSave_byId_idx" ON "WritingSave"("byId");

-- Every document from before is an essay (mentors comment, never edit).
ALTER TABLE "WritingDoc" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'ESSAY';
ALTER TABLE "WritingDoc" ADD COLUMN IF NOT EXISTS "editedById" TEXT;
ALTER TABLE "WritingDoc" ADD COLUMN IF NOT EXISTS "planOrderId" TEXT;
ALTER TABLE "WritingDoc" ADD COLUMN IF NOT EXISTS "planKey" TEXT;
ALTER TABLE "WritingDoc" ADD COLUMN IF NOT EXISTS "planMentorId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "WritingDoc_planOrderId_planKey_key" ON "WritingDoc"("planOrderId", "planKey");

ALTER TABLE "WritingDraft" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WritingDraft" ADD COLUMN IF NOT EXISTS "sheet" JSONB;
ALTER TABLE "WritingDraft" ADD COLUMN IF NOT EXISTS "savedById" TEXT;

-- Which mentor a comment is between (only that mentor and the student see it).
ALTER TABLE "WritingThread" ADD COLUMN IF NOT EXISTS "mentorId" TEXT;

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "planServices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "planNote" TEXT;
ALTER TABLE "HourTopUp" ADD COLUMN IF NOT EXISTS "planServices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "HourTopUp" ADD COLUMN IF NOT EXISTS "planNote" TEXT;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "writingParentToken" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_writingParentToken_key" ON "User"("writingParentToken");

DO $$ BEGIN
  ALTER TABLE "NotebookFolder" ADD CONSTRAINT "NotebookFolder_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "NotebookFolder" ADD CONSTRAINT "NotebookFolder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "NotebookFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WritingSave" ADD CONSTRAINT "WritingSave_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "WritingDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "WritingSave" ADD CONSTRAINT "WritingSave_byId_fkey" FOREIGN KEY ("byId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The old fixed folders (and each secondary's school) become the student's
-- own folders. Only the first time: when WritingDoc has no folderId yet.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'WritingDoc' AND column_name = 'folderId') THEN
    RETURN;
  END IF;
  ALTER TABLE "WritingDoc" ADD COLUMN "folderId" TEXT;
  UPDATE "WritingThread" t SET "mentorId" = t."authorId" FROM "WritingDoc" d WHERE d."id" = t."docId" AND t."authorId" <> d."studentId" AND t."mentorId" IS NULL;
  INSERT INTO "NotebookFolder" ("id", "name", "studentId")
    SELECT DISTINCT 'nbf' || md5(d."studentId" || ':' || d."folder"),
      CASE d."folder" WHEN 'PRIMARY' THEN 'Primary Application' WHEN 'SECONDARIES' THEN 'Secondaries' WHEN 'INTERVIEWS' THEN 'Interviews' ELSE 'My Notes' END,
      d."studentId"
    FROM "WritingDoc" d WHERE d."folder" IN ('PRIMARY', 'SECONDARIES', 'INTERVIEWS', 'NOTES') AND d."deletedAt" IS NULL
    ON CONFLICT DO NOTHING;
  INSERT INTO "NotebookFolder" ("id", "name", "studentId", "parentId")
    SELECT DISTINCT 'nbf' || md5(d."studentId" || ':SECONDARIES:' || d."school"), d."school", d."studentId", 'nbf' || md5(d."studentId" || ':SECONDARIES')
    FROM "WritingDoc" d WHERE d."folder" = 'SECONDARIES' AND d."school" IS NOT NULL AND d."deletedAt" IS NULL
    ON CONFLICT DO NOTHING;
  UPDATE "WritingDoc" SET "folderId" = 'nbf' || md5("studentId" || ':' || "folder" || CASE WHEN "folder" = 'SECONDARIES' AND "school" IS NOT NULL THEN ':' || "school" ELSE '' END)
    WHERE "folder" IN ('PRIMARY', 'SECONDARIES', 'INTERVIEWS', 'NOTES') AND "deletedAt" IS NULL;
END $$;

CREATE INDEX IF NOT EXISTS "WritingDoc_folderId_idx" ON "WritingDoc"("folderId");
DO $$ BEGIN
  ALTER TABLE "WritingDoc" ADD CONSTRAINT "WritingDoc_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "NotebookFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "NotebookFolder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WritingSave" ENABLE ROW LEVEL SECURITY;

-- Preview schema only (the site connects as mentorsmd_preview there):
-- GRANT ALL ON preview."NotebookFolder" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."NotebookFolder" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);
-- GRANT ALL ON preview."WritingSave" TO mentorsmd_preview; CREATE POLICY "preview app full access" ON preview."WritingSave" FOR ALL TO mentorsmd_preview USING (true) WITH CHECK (true);

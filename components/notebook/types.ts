import type { SheetData } from "@/lib/notebook/sheet";

// What GET /api/writing and GET /api/writing/[id] send (lib/writing.ts docSummary, docPayload).
export type Person = { id: string; name: string };
export type Share = { mentorId: string; name: string; photoUrl: string | null };
export type FileRow = {
  id: string; title: string; type: string; notesWith: string | null; folderId: string | null; editedById: string | null; minutesLogged: number; kind: string; status: string; updatedAt: string;
  shares: Share[]; shared: boolean; openComments: number;
  request: { mentorId: string; estMinutes: number; note: string | null; createdAt: string } | null;
  student?: Person;
};
export type Folder = { id: string; name: string; parentId: string | null; planMentorId: string | null };
export type Mentor = { id: string; name: string; photoUrl: string | null; minutesLeft: number; minutesPurchased: number; packages: string[] };
export type StudentData = {
  role: "student"; docs: FileRow[]; folders: Folder[]; mentors: Mentor[];
  deleted: { id: string; title: string; type: string; deletedAt: string }[];
  parent: { eligible: boolean; minor: boolean; on: boolean; link: string | null };
};
export type MentorData = { role: "mentor"; docs: FileRow[]; students: Person[]; hoursLeft: Record<string, number> };

export type Thread = {
  id: string; quote: string; anchor: number; createdAt: string; resolvedAt: string | null; resolvedBy: Person | null; author: Person; mentor: Person | null; tone: number;
  replies: { id: string; body: string; createdAt: string; author: Person & { isStudent: boolean } }[];
};
export type Draft = { id: string; name: string; isMain: boolean; html: string; sheet: SheetData | null; version: number; updatedAt: string };
export type FilePayload = {
  doc: {
    id: string; title: string; type: string; notesWith: string | null; kind: string; folderId: string | null; folderName: string | null; editedBy: Person | null; limitCount: number | null; limitUnit: string | null; status: string; updatedAt: string;
    student: Person; shares: (Share & { tone: number })[];
  };
  viewer: "student" | "mentor" | "admin";
  canEdit: boolean; canComment: boolean; canReply: boolean;
  drafts: Draft[]; threads: Thread[];
  requests: { id: string; mentorId: string; mentorName: string; estMinutes: number; note: string | null; createdAt: string }[];
  hours: { id: string; minutes: number; createdAt: string; note: string | null; mentorName: string }[];
  events: { id: string; createdAt: string; action: string; detail: string | null; actor: { name: string; role: string } | null }[];
  hoursLeft: Record<string, number>;
  shareable: { id: string; name: string; photoUrl: string | null; access: string; minutesLeft: number }[];
};

// What a package is for ("What Will You Work On Together?") and the files each answer starts in the student's Notebook,
// shared with that mentor. Pure: used by the checkout step (website and phone app's API), the package page and the
// server (lib/notebookPlan.ts makes the files).
import { SERVICES } from "@/lib/options";
import type { SheetData } from "@/lib/notebook/sheet";

export const PLAN_NOTE_MAX = 600;
export const PLAN_KEYS = SERVICES.map((s) => s.value);
export const planLabel = (key: string) => (key === "OTHER" ? "Something Else" : SERVICES.find((s) => s.value === key)?.label || key);

export type Starter = { key: string; type: "ESSAY" | "DOC" | "SHEET"; title: string; kind: string; limit?: [number, "CHARS" | "WORDS"]; html?: string; sheet?: SheetData };

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tasks = (items: string[]) => `<ul data-type="taskList">${items.map((t) => `<li data-type="taskItem" data-checked="false"><p>${esc(t)}</p></li>`).join("")}</ul>`;
const heads = (items: string[]) => items.map((t) => `<h2>${esc(t)}</h2><p></p>`).join("");
// A sheet with empty rows, column widths and, by column, a dropdown or checkboxes.
function sheet(cols: [name: string, width: number, extra?: string[] | "check"][], rows = 15): SheetData {
  const c: NonNullable<SheetData["fmt"]>["c"] = {};
  const o: string[][] = [];
  cols.forEach(([, , extra], j) => {
    if (!extra) return;
    if (extra !== "check") o.push(extra);
    for (let r = 1; r <= rows; r++) c[`${r}:${j}`] = extra === "check" ? { cb: 1 } : { dd: o.length - 1 };
  });
  return {
    cols: cols.map((x) => x[0]),
    rows: Array.from({ length: rows }, () => cols.map((x) => (x[2] === "check" ? "FALSE" : ""))),
    fmt: { c, ...(o.length ? { o } : {}), w: Object.fromEntries(cols.map((x, j) => [j, x[1]])), n: rows },
  };
}

// The document both people always get: goals (what the student wrote when buying), next steps and call notes.
export function notesStarter(mentorFirst: string, services: string[], note: string | null): Starter {
  const goals = [...services.filter((s) => s !== "OTHER").map(planLabel)];
  return {
    key: "NOTES", type: "DOC", kind: "NOTES", title: `Notes With ${mentorFirst}`,
    html: `<h2>What We’re Working On</h2>${goals.length ? `<ul>${goals.map((g) => `<li><p>${esc(g)}</p></li>`).join("")}</ul>` : ""}${(note || "").split(/\n+/).filter((x) => x.trim()).map((x) => `<p>${esc(x.trim())}</p>`).join("") || (goals.length ? "" : "<p></p>")}<h2>Next Steps</h2>${tasks([""])}<h2>Call Notes</h2><p></p>`,
  };
}

export const STARTERS: Record<string, Starter[]> = {
  PERSONAL_STATEMENT: [{ key: "PERSONAL_STATEMENT", type: "ESSAY", kind: "PERSONAL_STATEMENT", title: "Personal Statement", limit: [5300, "CHARS"] }],
  SECONDARIES: [
    { key: "SECONDARIES_SHEET", type: "SHEET", kind: "NOTES", title: "Secondaries Tracker", sheet: sheet([["School", 190], ["Prompt", 300], ["Limit", 90], ["Received", 110], ["Due", 110], ["Status", 130, ["Not Started", "Drafting", "In Review", "Submitted"]], ["Notes", 220]], 25) },
    { key: "SECONDARIES", type: "ESSAY", kind: "SECONDARY", title: "Secondary Essays" },
  ],
  ACTIVITIES: [
    { key: "ACTIVITIES_SHEET", type: "SHEET", kind: "NOTES", title: "Activities List", sheet: sheet([["Activity", 200], ["Type", 170], ["Organization", 180], ["Start", 100], ["End", 100], ["Hours", 80], ["Contact", 170], ["Most Meaningful", 130, "check"]]) },
    { key: "ACTIVITIES", type: "ESSAY", kind: "ACTIVITY", title: "Activity Descriptions" },
  ],
  MMI: [{ key: "MMI", type: "DOC", kind: "INTERVIEW", title: "MMI Practice", html: heads(["Stations We Practiced", "What Went Well", "What to Work On"]) }],
  TRADITIONAL_INTERVIEW: [{ key: "TRADITIONAL_INTERVIEW", type: "DOC", kind: "INTERVIEW", title: "Interview Answers", html: heads(["Tell Me About Yourself", "Why Medicine?", "Why This School?", "A Challenge I Faced", "Questions to Ask Them"]) }],
  SCHOOL_LIST: [{ key: "SCHOOL_LIST", type: "SHEET", kind: "NOTES", title: "School List", sheet: sheet([["School", 210], ["State", 70], ["MD or DO", 90, ["MD", "DO"]], ["Category", 110, ["Reach", "Target", "Likely"]], ["Median GPA", 100], ["Median MCAT", 110], ["Why This School", 260], ["Applying", 90, "check"]], 30) }],
  MCAT: [{ key: "MCAT", type: "SHEET", kind: "NOTES", title: "MCAT Study Plan", sheet: sheet([["Week Of", 110], ["Topics", 240], ["Practice", 200], ["Score", 80], ["Done", 70, "check"], ["Notes", 240]], 20) }],
  REAPPLICANT: [{ key: "REAPPLICANT", type: "DOC", kind: "NOTES", title: "Reapplication Review", html: heads(["Last Cycle", "What to Keep", "What to Change", "Timeline"]) }],
  OTHER: [],
};

// The names of the files a plan makes, for "This adds to your Notebook".
export const planFiles = (services: string[], mentorFirst: string): { title: string; type: Starter["type"] }[] =>
  [{ title: `Notes With ${mentorFirst}`, type: "DOC" as const }, ...services.flatMap((s) => (STARTERS[s] || []).map((x) => ({ title: x.title, type: x.type })))];

export type Plan = { services: string[]; note: string | null };
// Whatever was sent, as a plan: only known services, once each, and a short note.
export function cleanPlan(raw: unknown): Plan {
  const o = (raw && typeof raw === "object" ? raw : {}) as { services?: unknown; note?: unknown };
  const list = Array.isArray(o.services) ? o.services : [];
  return {
    services: PLAN_KEYS.filter((k) => list.includes(k)),
    note: typeof o.note === "string" ? o.note.trim().slice(0, PLAN_NOTE_MAX) || null : null,
  };
}
// What the checkout step still needs, or null when it's ready.
export function planProblem(p: Plan): string | null {
  if (!p.services.length) return "Pick at least one thing you'll work on.";
  if (p.services.includes("OTHER") && !p.note) return "Tell your mentor what \"Something Else\" is.";
  return null;
}

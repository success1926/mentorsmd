// Cleaning what the editor sends before it's saved. Only the formatting the toolbar can make is kept (fixed class
// names, headings, lists, checklists, tables, links); everything else is dropped and its words stay. Server only.
import sanitizeHtml from "sanitize-html";
import { richInput, richSanitize } from "@/lib/notebook/rich";

const RULES = richSanitize(["h2", "h3"]) as unknown as sanitizeHtml.IOptions;

export const cleanHtml = (html: string) => sanitizeHtml(richInput(String(html || "")), RULES);

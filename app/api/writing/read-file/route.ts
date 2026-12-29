import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { RATE_LIMITS, rateLimit, tooMany } from "@/lib/rateLimit";
import { fileText } from "@/lib/notebook/docText";
import { textToHtml } from "@/lib/writing";
import { LIMITS } from "@/lib/writingRules";

const MAX_FILE = 4 * 1024 * 1024;

// Upload a Word (.docx) or text file: reads its words so the page can start
// a new document or essay with them. The file itself isn't kept.
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof NextResponse) return me;
  const r = await rateLimit(RATE_LIMITS.messagesPerMinute, `read-file:${me.id}`);
  if (!r.ok) return tooMany(r.retryAfterSec, "Please wait a moment and try again.");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Pick a file." }, { status: 400 });
  if (file.size > MAX_FILE) return NextResponse.json({ error: "That file is too big. Files can be up to 4 MB." }, { status: 400 });
  let text: string | null = null;
  try {
    text = fileText(file.name, Buffer.from(await file.arrayBuffer()));
  } catch {
    // Not a real Word file.
  }
  if (text === null) return NextResponse.json({ error: "We can read Word (.docx) and text (.txt) files. For anything else, copy the words and paste them in." }, { status: 400 });
  const html = textToHtml(text);
  if (html.length > LIMITS.html) return NextResponse.json({ error: "That file is too long." }, { status: 400 });
  return NextResponse.json({ title: file.name.replace(/\.[^.]+$/, "").slice(0, LIMITS.title), html });
}

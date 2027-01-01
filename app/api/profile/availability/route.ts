import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { EXPIRE_NOW, PUBLIC_DATA_TAG } from "@/lib/publicCache";
import { LIMITS, parseDate } from "@/lib/validate";
import { checkText } from "@/lib/moderation";
import { createFlagsForFindings, textKey } from "@/lib/flags";
import { getSession, sessionUser } from "@/lib/session";

// Mentor-only: pause, unpause, remove or restore their own profile.
//   pause   { pausedUntil?: date, awayNote?: string } - hidden from search; returns automatically on pausedUntil
//   unpause                                          - visible again now
//   remove  { reason?: string }                      - hidden entirely; open orders continue
//   restore                                          - undo a self-removal (not an admin removal)
// Existing orders are never affected - the mentor still finishes them.
export async function POST(req: Request) {
  const me = sessionUser(await getSession());
  if (!me || me.role !== "SELLER") {
    return NextResponse.json({ error: "Mentor accounts only" }, { status: 403 });
  }
  const userId = me.id;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await readBody(req);
  const action = body.action;

  if (user.removedByAdmin) {
    return NextResponse.json({ error: "Your profile was removed by MentorsMD. Contact us to discuss it." }, { status: 403 });
  }

  // Paused by MentorsMD pending a safety review: only an admin can undo it.
  if (user.safetyHoldAt && action !== "remove") {
    return NextResponse.json({ error: "Your profile is paused while our team reviews your account. Contact us if you have questions." }, { status: 403 });
  }

  let data: Record<string, any>;
  switch (action) {
    case "pause": {
      let pausedUntil: Date | null = null;
      if (body.pausedUntil) {
        pausedUntil = parseDate(body.pausedUntil);
        if (!pausedUntil || pausedUntil.getTime() < Date.now()) {
          return NextResponse.json({ error: "Pick a return date in the future (within a year)" }, { status: 400 });
        }
      }
      if (body.awayNote !== undefined && body.awayNote !== null && (typeof body.awayNote !== "string" || body.awayNote.length > LIMITS.awayNote)) {
        return NextResponse.json({ error: `Away note must be under ${LIMITS.awayNote} characters` }, { status: 400 });
      }
      data = { profileStatus: "PAUSED", pausedUntil, awayNote: (body.awayNote || "").trim() || null };
      break;
    }
    case "unpause":
      data = { profileStatus: "ACTIVE", pausedUntil: null, awayNote: null };
      break;
    case "remove": {
      if (body.reason !== undefined && (typeof body.reason !== "string" || body.reason.length > LIMITS.reason)) {
        return NextResponse.json({ error: "Reason is too long" }, { status: 400 });
      }
      data = { profileStatus: "REMOVED", removedAt: new Date(), removedReason: (body.reason || "").trim() || null, removedByAdmin: false };
      break;
    }
    case "restore":
      if (user.profileStatus !== "REMOVED") return NextResponse.json({ error: "Your profile isn't removed" }, { status: 400 });
      data = { profileStatus: "ACTIVE", removedAt: null, removedReason: null, pausedUntil: null, awayNote: null };
      break;
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
    select: { profileStatus: true, pausedUntil: true, awayNote: true, removedAt: true },
  });

  // Students see the away note.
  const note = body.action === "pause" ? updated.awayNote : null;
  if (note) await createFlagsForFindings(checkText(note).findings, { evidence: note, subjectUserId: userId, dedupeKey: `away:${userId}:${textKey(note)}` });

  // Pausing or coming back shows on the public pages right away.
  revalidateTag(PUBLIC_DATA_TAG, EXPIRE_NOW);
  const activeOrders = await prisma.order.count({ where: { sellerId: userId, status: { in: ["IN_ESCROW", "COMPLETED"] } } });
  return NextResponse.json({ availability: updated, activeOrders });
}

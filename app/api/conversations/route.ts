import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { prisma } from "@/lib/prisma";
import { latestMessages, recentConversationIds } from "@/lib/latestMessages";
import { DEMO_ONLY, canMeet, isDemo } from "@/lib/demo";
import { blockBetween } from "@/lib/blocks";
import { gateBlockReason } from "@/lib/gate";
import { hoursSummary } from "@/lib/hours";
import { requireUser } from "@/lib/session";
import { OWN_PROFILE } from "@/lib/sides";

// New accounts (under NEW_ACCOUNT_DAYS old) can start at most
// NEW_ACCOUNT_DAILY_CONVERSATIONS new conversations with mentors a day.
// Slows down spam accounts without getting in real students' way.
const NEW_ACCOUNT_DAYS = 7;
const NEW_ACCOUNT_DAILY_CONVERSATIONS = 5;

// One conversation per (buyer, seller) pair - reused across every gig they
// discuss, so message history doesn't get fragmented per package.
export async function POST(req: Request) {
  const signedIn = await requireUser();
  if (signedIn instanceof NextResponse) return signedIn;

  const { sellerId } = await readBody(req);
  if (typeof sellerId !== "string") return NextResponse.json({ error: "That mentor doesn't exist" }, { status: 404 });
  const role = signedIn.role;
  const userId = signedIn.id;

  if (role !== "BUYER") {
    return NextResponse.json({ error: "Only student accounts can start a conversation with a mentor" }, { status: 403 });
  }

  const seller = await prisma.user.findUnique({ where: { id: sellerId } });
  if (!seller || seller.role !== "SELLER" || seller.profileStatus === "REMOVED") {
    return NextResponse.json({ error: "That mentor doesn't exist" }, { status: 404 });
  }
  // A demo mentor doesn't exist for real people (lib/demo.ts).
  if (!canMeet(userId, sellerId)) return NextResponse.json({ error: isDemo(sellerId) ? "That mentor doesn't exist" : DEMO_ONLY }, { status: isDemo(sellerId) ? 404 : 403 });
  if (seller.linkedUserId === userId) return NextResponse.json({ error: OWN_PROFILE }, { status: 403 });

  const existing = await prisma.conversation.findUnique({ where: { buyerId_sellerId: { buyerId: userId, sellerId } } });
  if (existing) return NextResponse.json({ conversation: existing });

  const me = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, safetyHoldAt: true, minorStatus: true } });
  if (!me) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (me.safetyHoldAt) {
    return NextResponse.json({ error: "Your account is paused while our team reviews it, so you can't start new conversations right now." }, { status: 403 });
  }
  // Date of birth, updated legal documents, parental consent (Phase 5).
  const gate = await gateBlockReason(userId);
  if (gate) return NextResponse.json({ error: gate, code: "ACCOUNT_GATE" }, { status: 403 });
  if (me.minorStatus && !seller.acceptsMinors) {
    return NextResponse.json({ error: "This mentor works with students 18 and over. Please choose another mentor." }, { status: 403 });
  }
  const blocks = await blockBetween(userId, sellerId);
  if (blocks.iBlocked || blocks.theyBlocked) {
    return NextResponse.json({ error: blocks.iBlocked ? "You blocked this mentor. Unblock them from their profile to message them." : "You can't message this mentor." }, { status: 403 });
  }
  if (Date.now() - me.createdAt.getTime() < NEW_ACCOUNT_DAYS * 86400_000) {
    const today = await prisma.conversation.count({ where: { buyerId: userId, createdAt: { gte: new Date(Date.now() - 86400_000) } } });
    if (today >= NEW_ACCOUNT_DAILY_CONVERSATIONS) {
      return NextResponse.json(
        { error: `New accounts can message up to ${NEW_ACCOUNT_DAILY_CONVERSATIONS} new mentors a day. Please continue your current conversations, or try again tomorrow.` },
        { status: 429 }
      );
    }
  }

  const conversation = await prisma.conversation.upsert({
    where: { buyerId_sellerId: { buyerId: userId, sellerId } },
    update: {},
    create: { buyerId: userId, sellerId },
  });

  return NextResponse.json({ conversation });
}

// Lists the current user's conversations (works for both buyers and sellers).
export async function GET() {
  const signedIn = await requireUser();
  if (signedIn instanceof NextResponse) return signedIn;

  const userId = signedIn.id;
  const role = signedIn.role;

  // Most recent activity first (a conversation's own createdAt never changes).
  const recent = await recentConversationIds(userId, role === "SELLER" ? "sellerId" : "buyerId");
  const [rows, latest] = await Promise.all([prisma.conversation.findMany({
    where: { id: { in: recent } },
    include: {
      buyer: { select: { id: true, name: true, photoUrl: true, minorStatus: true } },
      seller: { select: { id: true, name: true, credential: true, photoUrl: true } },
    },
  }), latestMessages("conversationId", recent)]);
  const conversations = rows
    .map((c) => ({ ...c, messages: latest.filter((m) => m.conversationId === c.id) }))
    .sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));

  // The context line under each name (redesign Oct 2026): the active
  // package and its hours left, or a booked intro call.
  const ids = conversations.map((c) => c.id);
  const [orders, intros] = ids.length
    ? await Promise.all([
        prisma.order.findMany({
          where: { conversationId: { in: ids }, kind: { not: null }, status: "IN_ESCROW" },
          select: {
            id: true, conversationId: true, packageTitle: true, minutesPurchased: true, createdAt: true,
            gig: { select: { title: true } },
            hourEntries: { select: { type: true, minutes: true, voidedAt: true, callBookingId: true } },
            callBookings: { select: { id: true, startTime: true, endTime: true, status: true, outcome: true, kind: true } },
          },
          orderBy: { createdAt: "desc" },
        }),
        prisma.callBooking.findMany({
          where: { kind: "INTRO", status: "BOOKED", endTime: { gt: new Date() }, ...(role === "SELLER" ? { mentorId: userId } : { studentId: userId }) },
          select: { studentId: true, mentorId: true, startTime: true },
        }),
      ])
    : [[], []];
  const withContext = conversations.map((c) => {
    const pkgs = orders.filter((o) => o.conversationId === c.id);
    const pkg = pkgs[0];
    const intro = intros.find((i) => i.studentId === c.buyerId && i.mentorId === c.sellerId);
    return {
      ...c,
      context: {
        package: pkg ? { id: pkg.id, title: pkg.packageTitle || pkg.gig.title, minutesLeft: hoursSummary(pkg).left, count: pkgs.length } : null,
        introCallAt: intro?.startTime ?? null,
      },
    };
  });

  return NextResponse.json({ conversations: withContext });
}

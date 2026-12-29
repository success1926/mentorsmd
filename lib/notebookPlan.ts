// Fills the Notebook in from what a package is for (lib/notebook/plan.ts):
// a "With <mentor>" folder, a notes document both people write in, and the
// starter files for each thing they'll work on, all shared with that mentor.
// Server only.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { firstName } from "@/lib/format";
import { STARTERS, notesStarter, cleanPlan, type Plan, type Starter } from "@/lib/notebook/plan";
import { sendLive } from "@/lib/realtime";

// Safe to run any number of times: each starter is made once per student
// and mentor (even if the student has renamed or deleted it since), and one
// from an earlier package is shared again rather than made twice. It never
// shares anything else the student has.
export async function fillNotebook(orderId: string): Promise<number> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, kind: true, status: true, buyerId: true, sellerId: true, planServices: true, planNote: true, gig: { select: { service: true } }, seller: { select: { name: true } } },
  });
  if (!order?.kind || order.status !== "IN_ESCROW") return 0;
  // Nothing picked (an older app, a gift): a specialized package still says what it's for.
  const services = order.planServices.length ? order.planServices : order.gig?.service && STARTERS[order.gig.service] ? [order.gig.service] : [];
  // One call on its own only fills the Notebook when they said what it's for.
  if (order.kind === "PAY_PER_CALL" && !services.length && !order.planNote) return 0;
  const first = firstName(order.seller.name);
  const starters: Starter[] = [notesStarter(first, services, order.planNote), ...services.flatMap((s) => STARTERS[s] || [])];

  const made = await prisma.$transaction(async (tx) => {
    // One package at a time per student, so two can't make the same folder.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"notebook:" + order.buyerId}))`;
    const had = await tx.writingDoc.findMany({ where: { studentId: order.buyerId, planMentorId: order.sellerId, planKey: { not: null } }, select: { id: true, planKey: true, planOrderId: true, deletedAt: true, shares: { where: { mentorId: order.sellerId }, select: { id: true } } } });
    let folder = await tx.notebookFolder.findFirst({ where: { studentId: order.buyerId, planMentorId: order.sellerId, deletedAt: null }, orderBy: { createdAt: "asc" } });
    let n = 0;
    for (const s of starters) {
      const mine = had.filter((d) => d.planKey === s.key);
      const live = mine.find((d) => !d.deletedAt);
      if (live) {
        // From an earlier package with this mentor: open it to them again.
        if (live.planOrderId !== order.id && !live.shares.length) await tx.writingShare.create({ data: { docId: live.id, mentorId: order.sellerId } });
        continue;
      }
      if (mine.some((d) => d.planOrderId === order.id)) continue; // they deleted it
      folder ??= await tx.notebookFolder.create({ data: { studentId: order.buyerId, name: `With ${first}`, planMentorId: order.sellerId } });
      await tx.writingDoc.create({
        data: {
          studentId: order.buyerId,
          title: s.title,
          type: s.type,
          kind: s.kind,
          folder: "OTHER",
          folderId: folder.id,
          limitCount: s.limit?.[0] ?? null,
          limitUnit: s.limit?.[1] ?? null,
          planOrderId: order.id,
          planKey: s.key,
          planMentorId: order.sellerId,
          drafts: { create: { name: "Draft 1", isMain: true, html: s.html ?? "", sheet: (s.sheet ?? undefined) as unknown as Prisma.InputJsonValue | undefined } },
          shares: { create: { mentorId: order.sellerId } },
          events: { create: { action: "FROM_PLAN", detail: order.seller.name } },
        },
      });
      n++;
    }
    return n;
  }, { timeout: 20_000 });
  if (made) await sendLive([order.buyerId, order.sellerId], "writing", {});
  return made;
}

// Hours added for something new: joined to the package's plan.
export async function addToPlan(orderId: string, extra: Plan) {
  if (!extra.services.length && !extra.note) return;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"plan:" + orderId}))`;
    const o = await tx.order.findUnique({ where: { id: orderId }, select: { planServices: true, planNote: true } });
    if (!o) return;
    const joined = cleanPlan({ services: [...o.planServices, ...extra.services], note: [o.planNote, extra.note].filter(Boolean).join("\n") });
    await tx.order.update({ where: { id: orderId }, data: { planServices: joined.services, planNote: joined.note } });
  });
}

import { revalidateTag } from "next/cache";
import { logAdminAction } from "@/lib/adminLog";
import { prisma } from "@/lib/prisma";
import { EXPIRE_NOW, PUBLIC_DATA_TAG } from "@/lib/publicCache";
import { REVIEW_REPORT_PREFIX } from "@/lib/reportReasons";

// Take a review off the site, or put it back (permission "flags"; buttons in
// Admin -> Disputes & Flags and on the mentor's profile). A removed review is
// hidden, not deleted: it's left out of every list, count and average
// (SHOWN_REVIEW, lib/reviewShown.ts), and the student can't post another one
// for the same package. Removing it closes the open reports about it. That
// doesn't count toward the student's three upheld flags; Warn does.

type Result = { ok: true } | { error: string; status: number };

export async function removeReview(id: string, adminId: string, reason: string): Promise<Result> {
  const why = reason.trim().slice(0, 1000);
  if (!why) return { error: "Add a reason for the removal. It's kept on record.", status: 400 };
  const review = await prisma.review.findUnique({ where: { id }, select: { id: true, rating: true, comment: true, orderId: true, buyerId: true, buyer: { select: { name: true } }, seller: { select: { name: true } } } });
  if (!review) return { error: "Review not found", status: 404 };
  const now = new Date();
  const done = await prisma.review.updateMany({ where: { id, removedAt: null }, data: { removedAt: now, removedById: adminId, removedReason: why } });
  if (done.count === 0) return { error: "This review was already removed. Refresh the page.", status: 409 };
  await prisma.flag.updateMany({
    where: { orderId: review.orderId, kind: "REPORT", status: "OPEN", reason: { startsWith: REVIEW_REPORT_PREFIX } },
    data: { status: "DISMISSED", action: "REVIEW_REMOVED", resolutionNote: why, resolvedAt: now, resolvedById: adminId },
  });
  await logAdminAction({
    adminId,
    action: "REVIEW_REMOVED",
    summary: `Removed ${review.buyer.name}'s ${review.rating}-star review of ${review.seller.name}`,
    targetType: "ORDER",
    targetId: review.orderId,
    targetUserId: review.buyerId,
    details: { reviewId: id, rating: review.rating, comment: review.comment, reason: why },
  });
  revalidateTag(PUBLIC_DATA_TAG, EXPIRE_NOW);
  return { ok: true };
}

export async function restoreReview(id: string, adminId: string): Promise<Result> {
  const review = await prisma.review.findUnique({ where: { id }, select: { rating: true, orderId: true, buyerId: true, buyer: { select: { name: true } }, seller: { select: { name: true } } } });
  if (!review) return { error: "Review not found", status: 404 };
  const done = await prisma.review.updateMany({ where: { id, removedAt: { not: null } }, data: { removedAt: null, removedById: null, removedReason: null } });
  if (done.count === 0) return { error: "This review is already on the site. Refresh the page.", status: 409 };
  await logAdminAction({
    adminId,
    action: "REVIEW_RESTORED",
    summary: `Put back ${review.buyer.name}'s ${review.rating}-star review of ${review.seller.name}`,
    targetType: "ORDER",
    targetId: review.orderId,
    targetUserId: review.buyerId,
    details: { reviewId: id },
  });
  revalidateTag(PUBLIC_DATA_TAG, EXPIRE_NOW);
  return { ok: true };
}

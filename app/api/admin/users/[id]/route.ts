import { SHOWN_REVIEW } from "@/lib/reviewShown";
import { NextResponse } from "next/server";
import { readBody } from "@/lib/body";
import { currentAdmin } from "@/lib/adminTeam";
import { cancelIntroCallsOf } from "@/lib/introCalls";
import { prisma } from "@/lib/prisma";
import { LIMITS } from "@/lib/validate";
import { hasAvailability } from "@/lib/schedule";
import { logAdminAction } from "@/lib/adminLog";
import { placeSafetyHold } from "@/lib/flags";
import { healthFor } from "@/lib/health";
import { describeFilters } from "@/lib/insights";
import { isProfileComplete, profileFieldsSelect, profileProgress, publishBlockers } from "@/lib/profileCompleteness";
import { syncProfileComplete } from "@/lib/profileSync";
import { isMentorListed, isMentorVisible } from "@/lib/mentor";
import { EXPIRE_NOW, PUBLIC_DATA_TAG } from "@/lib/publicCache";
import { revalidateTag } from "next/cache";
import { parseClientSchools } from "@/lib/mentorProfileInput";

async function requireAdmin(): Promise<string | null> {
  return (await currentAdmin("people"))?.id ?? null;
}

const ACTIVE_STATUSES = ["IN_ESCROW", "COMPLETED"] as const;

// One person's details for the admin "View" panel.
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!(await requireAdmin())) return NextResponse.json({ error: "Admin access required" }, { status: 403 });

  const user = await prisma.user.findUnique({
    where: { id: params.id },
    select: {
      id: true, name: true, email: true, role: true, credential: true, bio: true, photoUrl: true, createdAt: true,
      profileStatus: true, pausedUntil: true, awayNote: true, removedAt: true, removedReason: true, removedByAdmin: true,
      safetyHoldAt: true, safetyHoldReason: true, lastActiveAt: true, emailVerified: true, mentorAgreementVersion: true, mentorAgreementAt: true, dateOfBirth: true, minorStatus: true, becameAdultAt: true, acceptsMinors: true,
      mentorStage: true, schoolType: true, medicalSchool: true, ...profileFieldsSelect, bestForOther: true, clientSchools: true, linkedUser: { select: { id: true, role: true, removedByAdmin: true } }, profileCompleteAt: true, publishedByAdminAt: true, stripeAccountId: true, signupSource: true, signupDetail: true, weeklyHours: true, timeZone: true, externalCalUrl: true, googleCalConnectedAt: true,
      gigs: { where: { active: true }, select: { id: true, title: true, price: true, service: true, format: true, kind: true, active: true } },
    },
  });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const where = user.role === "SELLER" ? { sellerId: user.id } : { buyerId: user.id };
  const [orders, reviews, health, flags, actions, activity] = await Promise.all([
    prisma.order.findMany({
      where: { ...where, status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } },
      include: { gig: { select: { title: true } }, buyer: { select: { name: true } }, seller: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    user.role === "SELLER"
      ? prisma.review.aggregate({ where: { sellerId: user.id, ...SHOWN_REVIEW }, _avg: { rating: true }, _count: { _all: true } })
      : Promise.resolve(null),
    healthFor(user.id, user.role),
    prisma.flag.findMany({
      where: { subjectUserId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, createdAt: true, kind: true, source: true, severity: true, status: true, reason: true, action: true, resolvedAt: true, resolutionNote: true },
    }),
    prisma.adminAction.findMany({
      where: { targetUserId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { admin: { select: { name: true } } },
    }),
    // Private activity log (#86): what this person did, or (mentors) who
    // looked at their profile recently.
    prisma.activityEvent.findMany({
      where: user.role === "SELLER" ? { OR: [{ userId: user.id }, { mentorId: user.id }] } : { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, createdAt: true, kind: true, query: true, filters: true, resultCount: true, mentorId: true, path: true, user: { select: { name: true } } },
    }),
  ]);
  const viewedIds = Array.from(new Set(activity.map((a) => a.mentorId).filter(Boolean) as string[]));
  const viewedNames = new Map((await prisma.user.findMany({ where: { id: { in: viewedIds } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]));

  // The mentor's secret calendar address stays private, even from admins.
  const { weeklyHours, externalCalUrl, googleCalConnectedAt, stripeAccountId, ...rest } = user;
  return NextResponse.json({
    user: {
      ...rest,
      hasAvailability: hasAvailability(weeklyHours),
      externalCalConnected: !!externalCalUrl || !!googleCalConnectedAt,
      // Mentor profile completeness ("Finish your profile", N of 10).
      ...(user.role === "SELLER" ? { progress: profileProgress(user), listed: isMentorListed(user), publishBlockers: publishBlockers(user), payoutsConnected: !!stripeAccountId } : {}),
    },
    orders,
    health,
    flags,
    actions,
    activity: activity.map((a) => ({
      id: a.id,
      createdAt: a.createdAt,
      kind: a.kind,
      text:
        a.kind === "PROFILE_VIEW"
          ? a.mentorId === user.id
            ? `${a.user?.name || "A visitor"} viewed this profile`
            : `Viewed ${viewedNames.get(a.mentorId || "") || "a mentor"}'s profile`
          : a.kind === "SEARCH"
            ? `Searched ${[a.query ? `"${a.query}"` : "", describeFilters(a.filters)].filter(Boolean).join(" · ")} (${a.resultCount ?? "?"} found)`
            : a.kind === "VISIT"
              ? `Visited${a.path ? ` ${a.path}` : ""}`
              : "Signed up",
    })),
    rating: reviews ? { avg: reviews._avg.rating, count: reviews._count._all } : null,
  });
}

// Actions: publish | unpublish (mentors: on Browse before every profile
// section is finished), pause | unpause (mentors), remove { reason, both } | restore (anyone
// but admins). For someone with a student and a mentor side (lib/sides.ts)
// remove closes this side only, or both with { both: true }; restore opens
// this side only. Removing blocks sign-in and hides a mentor from the site.
// Open orders are NOT cancelled automatically - the response says how many
// there are, so the admin can refund or reassign them from each order.
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: "Admin access required" }, { status: 403 });

  const user = await prisma.user.findUnique({ where: { id: params.id } });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (user.role === "ADMIN") return NextResponse.json({ error: "Admin accounts can't be changed here" }, { status: 400 });

  const { action, reason, schools, both } = await readBody(req);
  let data: Record<string, any>;

  switch (action) {
    case "pause":
      // Paused pending review: mentors are hidden (and can't unpause
      // themselves), students can't send messages.
      await placeSafetyHold(user.id, typeof reason === "string" && reason.trim() ? reason.trim() : "Paused by an admin");
      data = {};
      break;
    case "unpause":
      data = {
        safetyHoldAt: null,
        safetyHoldReason: null,
        ...(user.role === "SELLER" && user.profileStatus === "PAUSED" ? { profileStatus: "ACTIVE", pausedUntil: null, awayNote: null } : {}),
      };
      break;
    case "remove":
      if (typeof reason !== "string" || !reason.trim()) {
        return NextResponse.json({ error: "Add a reason - it's kept on record" }, { status: 400 });
      }
      if (reason.length > LIMITS.reason) return NextResponse.json({ error: "Reason is too long" }, { status: 400 });
      data = { profileStatus: "REMOVED", removedAt: new Date(), removedReason: reason.trim(), removedByAdmin: true };
      break;
    case "restore":
      data = { profileStatus: "ACTIVE", removedAt: null, removedReason: null, removedByAdmin: false, pausedUntil: null, awayNote: null, safetyHoldAt: null, safetyHoldReason: null };
      break;
    case "clientSchools": {
      // "Successful clients at" logos on a mentor's card and profile (Nov
      // 2026), filled in by admins for mentors who were already listed.
      if (user.role !== "SELLER") return NextResponse.json({ error: "Only mentors have this" }, { status: 400 });
      const list = parseClientSchools(schools);
      if (!Array.isArray(list)) return NextResponse.json(list, { status: 400 });
      data = { clientSchools: list };
      break;
    }
    case "publish": {
      if (user.role !== "SELLER") return NextResponse.json({ error: "Only mentors have a public profile" }, { status: 400 });
      if (!isMentorVisible(user) || user.safetyHoldAt) {
        return NextResponse.json({ error: user.profileStatus === "REMOVED" ? "This mentor is removed. Restore them first." : "This mentor is paused. Unpause them first." }, { status: 400 });
      }
      const fields = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: profileFieldsSelect });
      const blockers = publishBlockers(fields);
      if (blockers.length) return NextResponse.json({ error: `This profile can't be published yet. It still needs ${blockers.join(", ")}.` }, { status: 400 });
      // A finished profile only needs listing; the override is for unfinished ones.
      data = isProfileComplete(fields) ? {} : { publishedByAdminAt: new Date() };
      break;
    }
    case "unpublish":
      if (!user.publishedByAdminAt) return NextResponse.json({ error: "This profile wasn't published by an admin. Use Pause to hide it." }, { status: 400 });
      data = { publishedByAdminAt: null };
      break;
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const labels: Record<string, string> = { publish: "Published the profile of", unpublish: "Unpublished the profile of", pause: "Paused", unpause: "Unpaused", remove: "Removed", restore: "Restored", clientSchools: "Updated the student acceptances of" };
  await logAdminAction({
    adminId,
    action: `USER_${String(action).toUpperCase()}`,
    summary: `${labels[action]} ${user.name} (${user.role === "SELLER" ? "mentor" : "student"})${action === "remove" ? `: ${String(reason).trim()}` : ""}`,
    targetType: "USER",
    targetId: user.id,
    targetUserId: user.id,
  });

  if (action === "remove") await cancelIntroCallsOf(user.id, adminId);

  // Blocking the whole person: the other side too, with its own record.
  const other = action === "remove" && both === true && user.linkedUserId
    ? await prisma.user.findFirst({ where: { id: user.linkedUserId, linkedUserId: user.id, removedByAdmin: false }, select: { id: true, name: true, role: true } })
    : null;
  if (other) {
    await cancelIntroCallsOf(other.id, adminId);
    await logAdminAction({
      adminId,
      action: "USER_REMOVE",
      summary: `Removed ${other.name} (${other.role === "SELLER" ? "mentor" : "student"}): ${String(reason).trim()}`,
      targetType: "USER",
      targetId: other.id,
      targetUserId: other.id,
    });
    await prisma.user.update({ where: { id: other.id }, data });
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data,
    select: { id: true, profileStatus: true, removedAt: true, removedReason: true, removedByAdmin: true, clientSchools: true },
  });

  // List or hide the profile now, and show any change on the public pages
  // straight away instead of within a minute.
  if (action === "publish" || action === "unpublish") await syncProfileComplete(user.id);
  if (user.role === "SELLER") revalidateTag(PUBLIC_DATA_TAG, EXPIRE_NOW);

  const activeOrders = await prisma.order.count({
    where: {
      status: { in: [...ACTIVE_STATUSES] },
      OR: [user.role === "SELLER" ? { sellerId: user.id } : { buyerId: user.id }, ...(other ? [other.role === "SELLER" ? { sellerId: other.id } : { buyerId: other.id }] : [])],
    },
  });

  return NextResponse.json({ user: updated, activeOrders });
}

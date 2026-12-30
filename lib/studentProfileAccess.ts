// Who can see a student's profile (lib/studentProfile.ts): admins who
// work with students (an order, a safety area, People or Notebooks), and a
// mentor the student has a conversation, a call booking or an order with,
// unless the student blocked them. Never public. Server only.
import { prisma } from "@/lib/prisma";
import { adminCan } from "@/lib/adminTeam";
import { ORDER_VIEW_PERMISSIONS } from "@/lib/adminPermissions";

export async function canSeeStudentProfile(viewer: { id: string; role: string }, studentId: string): Promise<boolean> {
  if (viewer.role === "ADMIN") return !!(await adminCan([...ORDER_VIEW_PERMISSIONS, "minors", "writing"]));
  if (viewer.role !== "SELLER" || viewer.id === studentId) return false;
  const [conversation, order, call, blocked] = await Promise.all([
    prisma.conversation.count({ where: { buyerId: studentId, sellerId: viewer.id } }),
    prisma.order.count({ where: { buyerId: studentId, sellerId: viewer.id } }),
    prisma.callBooking.count({ where: { studentId, mentorId: viewer.id } }),
    prisma.block.count({ where: { blockerId: studentId, blockedId: viewer.id } }),
  ]);
  return !blocked && conversation + order + call > 0;
}

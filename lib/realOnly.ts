// The database without demo accounts (lib/demo.ts), for Admin's lists and
// totals and the daily checks: every list, count and sum leaves out rows
// that belong to a demo account. Opening one record by id, and saving, work
// as usual. Server only.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEMO_PREFIX } from "@/lib/demo";

const not = (field: string) => ({ NOT: { [field]: { startsWith: DEMO_PREFIX } } });
// For fields that can be empty: an empty one is not a demo account.
const notOrEmpty = (field: string) => ({ OR: [{ [field]: null }, not(field)] });

const REAL: Record<string, object> = {
  User: not("id"),
  Order: { AND: [not("buyerId"), not("sellerId")] },
  Gig: not("sellerId"),
  Conversation: { AND: [not("buyerId"), not("sellerId")] },
  Message: not("senderId"),
  Review: { AND: [not("buyerId"), not("sellerId")] },
  HourEntry: { order: { AND: [not("buyerId"), not("sellerId")] } },
  HourTopUp: not("buyerId"),
  CreditEntry: not("userId"),
  MentorPayout: not("mentorId"),
  CycleResult: not("userId"),
  WritingDoc: not("studentId"),
  WritingEvent: { doc: not("studentId") },
  ActivityEvent: { AND: [notOrEmpty("userId"), notOrEmpty("mentorId")] },
  ScheduledEmailSent: not("userId"),
  // Demo accounts' addresses all start this way.
  EmailLog: { NOT: { toEmail: { startsWith: "success+demo" } } },
  Flag: { AND: [notOrEmpty("subjectUserId"), notOrEmpty("reporterId")] },
  CallBooking: { AND: [notOrEmpty("studentId"), notOrEmpty("mentorId"), { OR: [{ orderId: null }, { order: { AND: [not("buyerId"), not("sellerId")] } }] }] },
};
const READS = ["findMany", "count", "aggregate", "groupBy"];

export const realOnly = prisma.$extends(
  Prisma.defineExtension({
    name: "real-accounts-only",
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }: any) {
          const real = REAL[model];
          if (!real || !READS.includes(operation)) return query(args);
          return query({ ...args, where: { AND: [args?.where ?? {}, real] } });
        },
      },
    },
  })
) as unknown as typeof prisma;

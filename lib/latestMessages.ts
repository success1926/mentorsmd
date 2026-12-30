// The latest message of each package or conversation, and a person's most
// recently active conversations. Asked of the database directly, one row
// each: Prisma's own way loads every message first. Server only.
import { Prisma, type Message } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function latestMessages(by: "orderId" | "conversationId", ids: string[], notFrom?: string): Promise<Message[]> {
  if (!ids.length) return [];
  const column = by === "orderId" ? Prisma.sql`"orderId"` : Prisma.sql`"conversationId"`;
  return prisma.$queryRaw<Message[]>`
    SELECT m.* FROM unnest(${ids}::text[]) AS x(id)
    JOIN LATERAL (
      SELECT * FROM "Message" WHERE ${column} = x.id ${notFrom ? Prisma.sql`AND "senderId" <> ${notFrom}` : Prisma.empty}
      ORDER BY "createdAt" DESC LIMIT 1
    ) m ON true`;
}

// Newest activity first.
export async function recentConversationIds(userId: string, side: "buyerId" | "sellerId", take = 200): Promise<string[]> {
  const column = side === "sellerId" ? Prisma.sql`c."sellerId"` : Prisma.sql`c."buyerId"`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT c."id" FROM "Conversation" c
    LEFT JOIN LATERAL (SELECT "createdAt" FROM "Message" WHERE "conversationId" = c."id" ORDER BY "createdAt" DESC LIMIT 1) m ON true
    WHERE ${column} = ${userId}
    ORDER BY COALESCE(m."createdAt", c."createdAt") DESC LIMIT ${take}`;
  return rows.map((r) => r.id);
}

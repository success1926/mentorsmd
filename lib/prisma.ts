import { PrismaClient } from "@prisma/client";
import { safeValues } from "@/lib/safeText";

// Prevents creating a new PrismaClient on every hot reload in dev.
const globalForPrisma = global as unknown as { prisma: PrismaClient };

function makeClient() {
  const client = new PrismaClient();
  // Characters the database can't hold never reach it (lib/safeText.ts).
  client.$use((params, next) => next({ ...params, args: safeValues(params.args) }));
  return client;
}

export const prisma = globalForPrisma.prisma || makeClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

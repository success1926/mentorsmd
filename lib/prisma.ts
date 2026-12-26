import { PrismaClient } from "@prisma/client";
import { safeValues } from "@/lib/safeText";

// One client per server. Next.js can load this file more than once (each bundle
// has its own copy, and dev reloads it), and every client opens its own set of
// database connections.
const globalForPrisma = global as unknown as { prisma: PrismaClient };

function makeClient() {
  const client = new PrismaClient();
  // Characters the database can't hold never reach it (lib/safeText.ts).
  client.$use((params, next) => next({ ...params, args: safeValues(params.args) }));
  return client;
}

export const prisma = globalForPrisma.prisma || makeClient();

globalForPrisma.prisma = prisma;

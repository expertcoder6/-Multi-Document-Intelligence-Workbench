import { PrismaClient } from "@prisma/client";
import { env } from "../config/env";

const globalForPrisma = globalThis as typeof globalThis & {
  prismaClient?: PrismaClient;
};

export const prisma = globalForPrisma.prismaClient ?? new PrismaClient({
  log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
});

if (env.NODE_ENV !== "production") {
  globalForPrisma.prismaClient = prisma;
}

export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}

export async function checkDatabaseConnection(): Promise<void> {
  // Read a small indexed identifier so readiness also confirms migrations have run.
  await prisma.analysis.findFirst({ select: { id: true } });
}

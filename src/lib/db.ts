import { PrismaClient } from '@prisma/client';

let prisma: PrismaClient;

// Interactive transactions get a generous window: on serverless cold starts
// (and dev-mode first hits) the first transaction must also establish a new
// TLS connection to the database pooler, which can exceed Prisma's 5s default
// and fail with P2028 — observed on the payment-confirmation path.
const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 30_000 };

if (process.env.NODE_ENV === 'production') {
  prisma = new PrismaClient({ transactionOptions: TRANSACTION_OPTIONS });
} else {
  // Avoid instantiating too many PrismaClients in development
  const globalWithPrisma = global as typeof global & {
    prisma: PrismaClient;
  };
  if (!globalWithPrisma.prisma) {
    globalWithPrisma.prisma = new PrismaClient({ transactionOptions: TRANSACTION_OPTIONS });
  }
  prisma = globalWithPrisma.prisma;
}

/**
 * True when the client failed to initialise because DATABASE_URL is absent or
 * malformed — a setup problem, not a request problem.
 *
 * Without this, a developer running `next dev` with no .env gets a 500 and a
 * stack trace pointing at schema.prisma, which reads like a code bug in
 * whichever route was hit first. It is not: nothing connects to a database
 * that was never configured.
 */
export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && /^postgres(ql)?:\/\//.test(url));
}

export function isDatabaseSetupError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: string }).name ?? '';
  const message = (error as { message?: string }).message ?? '';
  return (
    name === 'PrismaClientInitializationError' ||
    message.includes('Environment variable not found: DATABASE_URL') ||
    message.includes('the URL must start with the protocol')
  );
}

export default prisma;

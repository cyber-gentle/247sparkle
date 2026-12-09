import prisma from '@/lib/db';
import { emailHealth } from '@/lib/email';

export type ReadinessResult = {
  ready: boolean;
  checks: {
    database: 'ok' | 'failed';
    // Email does not make the service unready — orders and payments work
    // without it — but it must be visible. Unconfigured email means customers
    // get no password resets and no order updates.
    email: 'ok' | 'sandbox' | 'unconfigured';
  };
};

const DATABASE_CHECK_TIMEOUT_MS = 2_000;

export async function checkReadiness(): Promise<ReadinessResult> {
  try {
    const databaseCheck = prisma.$queryRaw`SELECT 1`;
    await Promise.race([
      databaseCheck,
      new Promise((_, reject) => {
        setTimeout(
          () => reject(new Error('Database readiness check timed out')),
          DATABASE_CHECK_TIMEOUT_MS
        );
      }),
    ]);
    return {
      ready: true,
      checks: { database: 'ok', email: emailHealth().status },
    };
  } catch {
    return {
      ready: false,
      checks: { database: 'failed', email: emailHealth().status },
    };
  }
}

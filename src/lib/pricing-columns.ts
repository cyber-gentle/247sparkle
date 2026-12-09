import prisma from '@/lib/db';
import { logger } from '@/lib/logger';

let activeColumnAvailable: boolean | null = null;

/**
 * Whether `pricing.isActive` exists in this database yet.
 *
 * The column arrives with a migration, and a migration is not guaranteed to
 * have run by the time new code serves traffic — that is exactly what happened
 * on 2026-12-09: the code shipped, the column did not, and the public price
 * list returned 500 until it was caught.
 *
 * Every pricing query therefore asks first and degrades to "everything is
 * available" when the column is absent. Prices keep working; only the ability
 * to retire an item waits for the migration. Cached for the process lifetime,
 * because a schema change mid-process is not a case worth paying a query for.
 */
export async function hasPricingActiveColumn(): Promise<boolean> {
  if (activeColumnAvailable !== null) return activeColumnAvailable;

  try {
    const rows = await prisma.$queryRaw<Array<{ present: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'pricing'
          AND column_name = 'isActive'
      ) AS present
    `;
    activeColumnAvailable = Boolean(rows[0]?.present);
  } catch (error) {
    // If even this check fails, assume the column is there: that keeps the
    // query shape identical to the tested one, and the failure will surface
    // as a normal error rather than a silent wrong answer.
    logger.warn('pricing_column_check_failed', { error });
    activeColumnAvailable = true;
  }

  if (!activeColumnAvailable) {
    logger.warn('pricing_isActive_missing', {
      note: 'prices still serve; retiring an item is unavailable until the migration runs',
    });
  }

  return activeColumnAvailable;
}

/** Test hook: forget the cached answer. */
export function resetPricingColumnCache() {
  activeColumnAvailable = null;
}

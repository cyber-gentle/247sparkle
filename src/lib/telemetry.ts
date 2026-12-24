import prisma from '@/lib/db';

/**
 * Counts of how far customers get through booking, and of errors, kept in our
 * own database so nothing is sent to an analytics company. No event says who
 * the person was.
 */
export const CHECKOUT_STEPS = ['STARTED', 'DETAILS', 'REVIEW', 'PAY_PRESSED'] as const;
export type CheckoutStep = (typeof CHECKOUT_STEPS)[number];

export const TELEMETRY_ENTITY = 'TELEMETRY';
export const checkoutAction = (step: CheckoutStep) => `CHECKOUT_${step}`;
export const ERROR_ACTIONS = ['SERVER_ERROR', 'PAGE_ERROR'] as const;

export async function recordCheckoutStep(step: CheckoutStep): Promise<void> {
  await prisma.auditLog.create({
    data: { action: checkoutAction(step), entityType: TELEMETRY_ENTITY },
  });
}

/** An error repeating many times a minute is written once a minute per server. */
const REPEAT_MS = 60_000;
const MAX_TRACKED = 200;
const lastRecorded = new Map<string, number>();

/**
 * Record an error for the admin Insights page. `label` says where it happened
 * and must not contain customer data: the detail stays in the server logs.
 * Never throws, and never logs, because logging an error calls this.
 */
export async function recordError(
  action: (typeof ERROR_ACTIONS)[number],
  label: string,
  now: number = Date.now()
): Promise<void> {
  const key = `${action}:${label.slice(0, 200)}`;
  const last = lastRecorded.get(key);
  if (last !== undefined && now - last < REPEAT_MS) return;
  if (lastRecorded.size >= MAX_TRACKED) lastRecorded.clear();
  lastRecorded.set(key, now);
  try {
    await prisma.auditLog.create({
      data: { action, entityType: TELEMETRY_ENTITY, entityId: label.slice(0, 200) },
    });
  } catch {
    // The database may be the thing that is broken. The server log still has it.
  }
}

/** Replace ids in a path, so errors on one page are counted together. */
export function pathPattern(path: string): string {
  return path
    .split(/[?#]/)[0]
    .split('/')
    .map((part) => (/\d/.test(part) || part.length > 24 ? ':id' : part))
    .join('/')
    .slice(0, 150);
}

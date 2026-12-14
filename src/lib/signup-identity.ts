import prisma from '@/lib/db';

/**
 * One person, one account.
 *
 * The three keys come from identity.ts: a lower-cased email, a canonical phone
 * (234XXXXXXXXXX), and a keyed fingerprint of the NIN. Any one of them matching
 * an existing row means this person already has an account, whatever role it
 * is for — a rider cannot also register as a partner under another spelling of
 * the same phone number.
 *
 * The response deliberately says only that an account exists. It does not say
 * which field matched, what role the account has, or any part of its email,
 * so a rejected signup cannot be used to discover who owns a number.
 */
export const DUPLICATE_ACCOUNT_MESSAGE =
  'An account already exists with these details. Sign in instead, or contact support if you need help.';

export type IdentityQuery = {
  email: string;
  phoneKey: string | null;
  ninFingerprint?: string | null;
};

/** True when any of the supplied keys is already on an account. */
export async function findExistingAccount(identity: IdentityQuery): Promise<boolean> {
  const or: Array<Record<string, string>> = [{ email: identity.email }];

  if (identity.phoneKey) or.push({ phoneKey: identity.phoneKey });
  if (identity.ninFingerprint) or.push({ ninFingerprint: identity.ninFingerprint });

  const existing = await prisma.user.findFirst({
    where: { OR: or },
    select: { id: true },
  });

  return existing !== null;
}

/**
 * Prisma's unique-constraint failure.
 *
 * The pre-check above cannot close the race between two signups arriving at
 * once, so the unique indexes are the real guarantee. When one fires, the
 * caller answers with the same generic duplicate message rather than a 500.
 */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

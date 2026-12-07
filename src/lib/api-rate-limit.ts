import prisma from '@/lib/db';
import { NextResponse, type NextRequest } from 'next/server';
import { isIP } from 'node:net';

export type RateLimitPolicy = {
  limit: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

const localWindows = new Map<string, { count: number; resetAt: number }>();

export const RATE_LIMIT_POLICIES = {
  auth: { limit: 10, windowMs: 60_000 },
  // Stricter bucket for the admin login: a smaller attack surface warrants a
  // tighter leash than the general auth policy.
  adminAuth: { limit: 5, windowMs: 60_000 },
  certificateLookup: { limit: 20, windowMs: 60_000 },
  paymentVerification: { limit: 10, windowMs: 60_000 },
  // Public testimonial submissions — loose enough for real customers,
  // tight enough to blunt spam before moderation.
  testimonialSubmission: { limit: 3, windowMs: 60_000 },
  // Public quotation requests (contact form) — matches the contact-message
  // policy's intent; separate bucket so one form can't exhaust the other.
  quotationSubmission: { limit: 5, windowMs: 60_000 },
  upload: { limit: 5, windowMs: 60_000 },
  mutation: { limit: 60, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export function getClientIp(headers: Headers): string {
  // Trust a platform-specific header only when explicitly configured after
  // confirming that the ingress overwrites it. Never trust Netlify's header
  // on Render. If the configured header is missing or invalid, share a safe
  // fallback bucket rather than accepting another attacker-supplied header.
  const trustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER?.trim();
  if (trustedHeader) {
    const value = headers.get(trustedHeader)?.trim();
    return value && isIP(value) ? value : 'unknown';
  }

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded.split(',');
    const rightmost = parts[parts.length - 1]?.trim();
    if (rightmost && isIP(rightmost)) return rightmost;
  }

  return 'unknown';
}

function limitInMemory(key: string, policy: RateLimitPolicy): RateLimitResult {
  const now = Date.now();
  if (localWindows.size >= 10_000) {
    for (const [storedKey, window] of localWindows) {
      if (window.resetAt <= now) localWindows.delete(storedKey);
    }
    if (localWindows.size >= 10_000 && !localWindows.has(key)) key = '__overflow__';
  }
  const existing = localWindows.get(key);

  if (!existing || existing.resetAt <= now) {
    localWindows.set(key, { count: 1, resetAt: now + policy.windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  return existing.count <= policy.limit
    ? { allowed: true, retryAfterSeconds: 0 }
    : { allowed: false, retryAfterSeconds: Math.ceil((existing.resetAt - now) / 1000) };
}

export async function enforceRateLimit(
  key: string,
  policy: RateLimitPolicy
): Promise<RateLimitResult> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + policy.windowMs);

  try {
    // A single UPSERT serializes concurrent resets and increments per key.
    const [result] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
      INSERT INTO "rate_limit_buckets" ("key", "count", "resetAt", "updatedAt")
      VALUES (${key}, 1, ${resetAt}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "rate_limit_buckets"."resetAt" <= ${now}
          THEN 1 ELSE "rate_limit_buckets"."count" + 1 END,
        "resetAt" = CASE WHEN "rate_limit_buckets"."resetAt" <= ${now}
          THEN ${resetAt} ELSE "rate_limit_buckets"."resetAt" END,
        "updatedAt" = ${now}
      RETURNING "count", "resetAt"
    `;

    return result.count <= policy.limit
      ? { allowed: true, retryAfterSeconds: 0 }
      : {
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((result.resetAt.getTime() - now.getTime()) / 1000)
          ),
        };
  } catch {
    // Local development and temporary database outages retain a bounded fallback.
    return limitInMemory(key, policy);
  }
}

export async function rateLimitRequest(
  request: NextRequest,
  scope: string,
  policy: RateLimitPolicy
): Promise<NextResponse | null> {
  const result = await enforceRateLimit(`${scope}:${getClientIp(request.headers)}`, policy);
  return result.allowed
    ? null
    : NextResponse.json(
        { error: 'Too many requests. Please try again shortly.' },
        { status: 429, headers: { 'Retry-After': String(result.retryAfterSeconds) } }
      );
}

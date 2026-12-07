import { describe, expect, it } from 'vitest';
import prisma from '@/lib/db';
import { enforceRateLimit } from '@/lib/api-rate-limit';

describe('database-backed rate limiter', () => {
  it('counts concurrent first requests without resetting the bucket', async () => {
    const key = 'integration:concurrent-rate-limit';
    await prisma.rateLimitBucket.deleteMany({ where: { key } });
    const results = await Promise.all(
      Array.from({ length: 12 }, () => enforceRateLimit(key, { limit: 5, windowMs: 60_000 }))
    );
    const bucket = await prisma.rateLimitBucket.findUniqueOrThrow({ where: { key } });
    expect(bucket.count).toBe(12);
    expect(results.filter((result) => result.allowed)).toHaveLength(5);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockRejectedValue(new Error('database unavailable')),
}));

vi.mock('@/lib/db', () => ({ default: database }));

import { enforceRateLimit, getClientIp } from '../../src/lib/api-rate-limit';

afterEach(() => vi.unstubAllEnvs());

describe('shared rate-limit interface', () => {
  it('does not trust a Netlify header on other hosts', () => {
    vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', '');
    const headers = new Headers({
      'x-nf-client-connection-ip': '192.0.2.8',
      'x-forwarded-for': '198.51.100.4',
    });
    expect(getClientIp(headers)).toBe('198.51.100.4');
  });

  it('uses only the explicitly trusted header and rejects invalid values', () => {
    vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', 'cf-connecting-ip');
    expect(
      getClientIp(
        new Headers({ 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '198.51.100.4' })
      )
    ).toBe('203.0.113.5');
    expect(
      getClientIp(new Headers({ 'cf-connecting-ip': 'forged', 'x-forwarded-for': '198.51.100.4' }))
    ).toBe('unknown');
  });

  it('uses the database result returned by the atomic upsert', async () => {
    database.$queryRaw.mockResolvedValueOnce([
      { count: 3, resetAt: new Date(Date.now() + 30_000) },
    ]);
    await expect(
      enforceRateLimit('test:shared', { limit: 2, windowMs: 60_000 })
    ).resolves.toMatchObject({ allowed: false });
  });
  it('uses a bounded local fallback when the shared database store is unavailable', async () => {
    const policy = { limit: 1, windowMs: 60_000 };

    await expect(enforceRateLimit('test:fallback-key', policy)).resolves.toMatchObject({
      allowed: true,
    });
    await expect(enforceRateLimit('test:fallback-key', policy)).resolves.toMatchObject({
      allowed: false,
    });
  });
});

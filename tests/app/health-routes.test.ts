import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const health = vi.hoisted(() => ({
  checkReadiness: vi.fn(),
}));
const logger = vi.hoisted(() => ({
  error: vi.fn(),
}));

vi.mock('@/lib/health', () => ({ checkReadiness: health.checkReadiness }));
vi.mock('@/lib/logger', () => ({ logger }));

import { GET as healthCheck } from '@/app/api/health/route';
import { GET as readinessCheck } from '@/app/api/readiness/route';
import { middleware } from '@/middleware';

describe('operations health endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a cache-safe public liveness response without touching the database', async () => {
    const response = await healthCheck();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(await response.json()).toMatchObject({ status: 'ok', service: '247Sparkle' });
    expect(health.checkReadiness).not.toHaveBeenCalled();
  });

  it('returns generic readiness state and logs a failed dependency without error details', async () => {
    health.checkReadiness.mockResolvedValue({
      ready: false,
      checks: { database: 'failed', email: 'unconfigured' },
    });

    const response = await readinessCheck();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      status: 'not_ready',
      service: '247Sparkle',
      checks: { database: 'failed', email: 'unconfigured' },
    });
    expect(logger.error).toHaveBeenCalledWith('readiness_check_failed', {
      checks: { database: 'failed', email: 'unconfigured' },
    });
  });

  it('returns a ready response when the database check succeeds', async () => {
    health.checkReadiness.mockResolvedValue({
      ready: true,
      checks: { database: 'ok', email: 'ok' },
    });

    const response = await readinessCheck();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'ready',
      checks: { database: 'ok', email: 'ok' },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('allows anonymous health and readiness probes through middleware', async () => {
    const [healthResponse, readinessResponse] = await Promise.all([
      middleware(new NextRequest('http://localhost:4028/api/health')),
      middleware(new NextRequest('http://localhost:4028/api/readiness')),
    ]);

    expect(healthResponse.status).toBe(200);
    expect(readinessResponse.status).toBe(200);
  });
});

describe('readiness reports whether email can be delivered', () => {
  it('flags unconfigured email so a silent no-email deploy is visible', async () => {
    const { emailHealth } = await import('@/lib/email');
    const previous = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;

    expect(emailHealth()).toMatchObject({ status: 'unconfigured', provider: 'none' });

    process.env.RESEND_API_KEY = 're_test_key';
    expect(emailHealth()).toMatchObject({ status: 'ok', provider: 'resend' });

    // Sandbox mode: configured, but only the account owner can receive mail.
    process.env.EMAIL_SANDBOX = 'true';
    expect(emailHealth()).toMatchObject({ status: 'sandbox', provider: 'resend' });

    delete process.env.EMAIL_SANDBOX;
    if (previous === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previous;
  });
});

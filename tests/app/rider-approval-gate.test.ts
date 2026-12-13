import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rider: { findUnique: vi.fn(), update: vi.fn() },
  order: { findMany: vi.fn(), findUnique: vi.fn() },
  commission: { aggregate: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({
  requireRole: vi.fn().mockResolvedValue({ ok: true, session: { userId: 'u1', role: 'RIDER' } }),
}));
vi.mock('@/lib/api-rate-limit', () => ({
  rateLimitRequest: vi.fn().mockResolvedValue(null),
  RATE_LIMIT_POLICIES: { mutation: {} },
}));
vi.mock('@/lib/order-integrity', () => ({ assignRiderToPaidOrder: vi.fn() }));
vi.mock('@/lib/order-notifications', () => ({ notifyOrderStatusChange: vi.fn() }));

import { GET } from '@/app/api/riders/jobs/route';

function riderRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    userId: 'u1',
    availabilityStatus: 'OFF_DUTY',
    approvalStatus: 'APPROVED',
    verificationStatus: 'VERIFIED',
    verificationReason: null,
    walletBalance: 0,
    walletBalanceKobo: 0,
    user: { fullName: 'Musa Rider' },
    ...overrides,
  };
}

describe('an unapproved rider cannot see customer data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.commission.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
  });

  it('returns no jobs at all while PENDING', async () => {
    db.rider.findUnique.mockResolvedValue(riderRecord({ approvalStatus: 'PENDING' }));

    const response = await GET(new NextRequest('http://localhost/api/riders/jobs'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.restricted).toBe(true);
    // Same keys as the unrestricted payload: the dashboard reads jobs and
    // assignedJobs, and a rename here made the gate invisible in the UI.
    expect(body.jobs).toEqual([]);
    expect(body.assignedJobs).toEqual([]);
    expect(body.availableJobs).toBeUndefined();
    expect(body.activeJobs).toBeUndefined();
    // Without a name the header reads "Welcome back, Rider Dashboard".
    expect(body.rider.fullName).toBe('Musa Rider');
    // The order query must never run for an unapproved rider.
    expect(db.order.findMany).not.toHaveBeenCalled();
  });

  it('does not leak a customer phone number anywhere in the payload', async () => {
    db.rider.findUnique.mockResolvedValue(riderRecord({ approvalStatus: 'PENDING' }));

    const response = await GET(new NextRequest('http://localhost/api/riders/jobs'));
    const serialized = JSON.stringify(await response.json());

    expect(serialized).not.toContain('phone');
    expect(serialized).not.toContain('customer');
  });

  it('tells them why, instead of an empty dashboard that looks broken', async () => {
    db.rider.findUnique.mockResolvedValue(riderRecord({ approvalStatus: 'PENDING' }));

    const body = await (await GET(new NextRequest('http://localhost/api/riders/jobs'))).json();

    expect(body.message).toMatch(/awaiting approval/i);
  });

  it('returns their own verification state so the UI can act on it', async () => {
    db.rider.findUnique.mockResolvedValue(
      riderRecord({
        approvalStatus: 'PENDING',
        verificationStatus: 'FAILED',
        verificationReason: 'NIN: NAME_MISMATCH',
      })
    );

    const body = await (await GET(new NextRequest('http://localhost/api/riders/jobs'))).json();

    expect(body.rider.verificationStatus).toBe('FAILED');
    expect(body.rider.verificationReason).toContain('NAME_MISMATCH');
  });

  it('still exposes jobs to an approved rider', async () => {
    db.rider.findUnique.mockResolvedValue(riderRecord());
    db.order.findMany.mockResolvedValue([]);

    const body = await (await GET(new NextRequest('http://localhost/api/riders/jobs'))).json();

    expect(body.restricted).toBeUndefined();
    expect(db.order.findMany).toHaveBeenCalled();
  });

  it('applies the same rule to a SUSPENDED rider', async () => {
    db.rider.findUnique.mockResolvedValue(riderRecord({ approvalStatus: 'SUSPENDED' }));

    const body = await (await GET(new NextRequest('http://localhost/api/riders/jobs'))).json();

    expect(body.restricted).toBe(true);
    expect(db.order.findMany).not.toHaveBeenCalled();
  });
});

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({
  requireRole: vi
    .fn()
    .mockResolvedValue({ ok: true, session: { userId: 'admin-1', role: 'ADMIN' } }),
}));

import { PUT } from '@/app/api/admin/partners/[id]/route';

function request(body: unknown) {
  return new NextRequest('http://localhost/api/admin/partners/p1', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'p1' });

function partnerRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    businessName: 'Sparkle Cleaning',
    approvalStatus: 'PENDING',
    verificationStatus: 'VERIFIED',
    verificationReason: null,
    ninPhotoUrl: 'secure/identity/u1.jpg',
    user: { fullName: 'Sparkle Cleaning', email: 'p@example.com' },
    ...overrides,
  };
}

describe('partner approval is gated on verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.auditLog.create.mockResolvedValue({});
    db.partner.update.mockImplementation(async ({ data }) => partnerRecord(data));
  });

  it('refuses to approve an unverified partner', async () => {
    db.partner.findUnique.mockResolvedValue({
      verificationStatus: 'UNVERIFIED',
      verificationReason: null,
    });

    const response = await PUT(request({ action: 'APPROVE' }), { params });

    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe('VERIFICATION_REQUIRED');
    expect(db.partner.update).not.toHaveBeenCalled();
  });

  it('refuses to approve a partner whose verification FAILED, and says why', async () => {
    db.partner.findUnique.mockResolvedValue({
      verificationStatus: 'FAILED',
      verificationReason: 'CAC: NOT_ACTIVE: Not Active',
    });

    const response = await PUT(request({ action: 'APPROVE' }), { params });
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.verificationReason).toContain('NOT_ACTIVE');
  });

  it('approves a verified partner', async () => {
    db.partner.findUnique.mockResolvedValue({
      verificationStatus: 'VERIFIED',
      verificationReason: null,
    });

    const response = await PUT(request({ action: 'APPROVE' }), { params });

    expect(response.status).toBe(200);
    expect(db.partner.update).toHaveBeenCalled();
  });

  it('allows an explicit override, and records it as an override', async () => {
    db.partner.findUnique.mockResolvedValue({
      verificationStatus: 'FAILED',
      verificationReason: 'DOJAH_NOT_CONFIGURED',
    });

    const response = await PUT(request({ action: 'APPROVE', overrideVerification: true }), {
      params,
    });

    expect(response.status).toBe(200);
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PARTNER_APPROVED_VERIFICATION_OVERRIDE',
        userId: 'admin-1',
      }),
    });
  });

  it('does not require verification to reject or suspend', async () => {
    db.partner.findUnique.mockResolvedValue({ verificationStatus: 'UNVERIFIED' });

    expect((await PUT(request({ action: 'REJECT' }), { params })).status).toBe(200);
    expect((await PUT(request({ action: 'SUSPEND' }), { params })).status).toBe(200);
  });

  it('never returns the NIN photo path to the client', async () => {
    db.partner.findUnique.mockResolvedValue({ verificationStatus: 'VERIFIED' });

    const response = await PUT(request({ action: 'APPROVE' }), { params });
    const body = await response.json();

    expect(JSON.stringify(body)).not.toContain('secure/identity');
  });
});

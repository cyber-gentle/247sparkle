import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn(), updateMany: vi.fn() },
  user: { update: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);
vi.mock('@/lib/api-rate-limit', () => ({
  RATE_LIMIT_POLICIES: { mutation: {} },
  rateLimitRequest: vi.fn().mockResolvedValue(null),
}));
import { PUT } from '@/app/api/partner/profile/route';
function req(data: unknown) {
  return new NextRequest('http://localhost/api/partner/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

describe('partner profile protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'partner-user', role: 'PARTNER' },
    });
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1', approvalStatus: 'APPROVED' });
    db.partner.updateMany.mockResolvedValue({ count: 1 });
  });
  it.each(['businessName', 'ownerName', 'phone', 'address'])(
    'rejects attempts to change %s',
    async (field) => {
      const response = await PUT(req({ [field]: 'changed', openingTime: '09:00' }));
      expect(response.status).toBe(403);
      expect(db.partner.updateMany).not.toHaveBeenCalled();
      expect(db.user.update).not.toHaveBeenCalled();
    }
  );
  it('allows approved partners to update operating hours without touching identity', async () => {
    const response = await PUT(
      req({ openingTime: '09:00', closingTime: '18:00', daysOfOpening: ['Mon', 'Tue'] })
    );
    expect(response.status).toBe(200);
    const args = db.partner.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({ id: 'partner-1', approvalStatus: 'APPROVED' });
    expect(args.data.daysOfOpening).toBe('["Mon","Tue"]');
    expect(args.data).not.toHaveProperty('businessName');
    expect(args.data).not.toHaveProperty('address');
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('allows a partial bank or workload update without identity fields', async () => {
    expect((await PUT(req({ workloadStatus: 'BUSY' }))).status).toBe(200);
    expect((await PUT(req({ accountName: 'Shop Account' }))).status).toBe(200);
  });
  it('does not let suspended partners edit their profile', async () => {
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1', approvalStatus: 'SUSPENDED' });
    expect((await PUT(req({ openingTime: '09:00' }))).status).toBe(403);
    expect(db.partner.updateMany).not.toHaveBeenCalled();
  });
  it('rejects unknown fields and unauthorized roles', async () => {
    expect((await PUT(req({ ownerPhotoUrl: 'unapproved' }))).status).toBe(400);
    auth.requireRole.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });
    expect((await PUT(req({ workloadStatus: 'BUSY' }))).status).toBe(403);
    expect(db.partner.updateMany).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ partner: { findUnique: vi.fn(), update: vi.fn() } }));
vi.mock('@/lib/db', () => ({ default: db }));
const dojah = vi.hoisted(() => ({ isDojahConfigured: vi.fn(() => true), verifyCompany: vi.fn() }));
vi.mock('@/lib/dojah', () => dojah);

import { verifyPartner } from '@/lib/partner-verification';

const partner = (livenessStatus: string | null) =>
  db.partner.findUnique.mockResolvedValue({
    id: 'p1',
    businessName: 'Sample Wash',
    cacNumber: 'BN1234567',
    livenessStatus,
    livenessReason: livenessStatus === 'FAILED' ? 'Face did not match' : null,
  });

describe('checking a partner again', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.partner.update.mockResolvedValue({});
    dojah.verifyCompany.mockResolvedValue({ verified: true, companyName: 'SAMPLE WASH' });
  });

  it.each([
    ['VERIFIED', 'VERIFIED'],
    ['PENDING_REVIEW', 'PENDING_REVIEW'],
    ['FAILED', 'FAILED'],
    // Signed up before owners were checked.
    [null, 'FAILED'],
  ])('with an owner who is %s ends %s', async (owner, expected) => {
    partner(owner);
    expect((await verifyPartner('p1')).status).toBe(expected);
    const { data } = db.partner.update.mock.calls[0][0];
    expect(data.verificationStatus).toBe(expected);
    // The business itself did pass.
    expect(data.cacVerifiedAt).toBeInstanceOf(Date);
  });

  it('fails when the business is not registered, whoever owns it', async () => {
    partner('VERIFIED');
    dojah.verifyCompany.mockResolvedValue({ verified: false, reason: 'NO_RECORD' });
    expect((await verifyPartner('p1')).status).toBe('FAILED');
    expect(db.partner.update.mock.calls[0][0].data.cacVerifiedAt).toBeNull();
  });
});

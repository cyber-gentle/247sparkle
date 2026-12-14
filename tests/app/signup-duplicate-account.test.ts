import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
  },
}));

const rateLimit = vi.hoisted(() => ({
  rateLimitRequest: vi.fn().mockResolvedValue(null),
  RATE_LIMIT_POLICIES: { auth: {}, mutation: {} },
}));

const liveness = vi.hoisted(() => ({
  checkSignupLiveness: vi.fn(),
  isProviderFault: vi.fn(() => false),
  noteSignupAttempt: vi.fn(() => ({ allowed: true })),
  storeSignupSelfie: vi.fn().mockResolvedValue(null),
  resetSignupAttempts: vi.fn(),
}));

const dojah = vi.hoisted(() => ({ verifyCompany: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-rate-limit', () => ({
  rateLimitRequest: rateLimit.rateLimitRequest,
  RATE_LIMIT_POLICIES: rateLimit.RATE_LIMIT_POLICIES,
}));
vi.mock('@/lib/signup-liveness', () => liveness);
vi.mock('@/lib/dojah', () => dojah);
vi.mock('bcryptjs', () => ({ hash: vi.fn().mockResolvedValue('hashed') }));

import { POST as customerSignup } from '@/app/api/auth/customer/signup/route';
import { POST as riderSignup } from '@/app/api/auth/rider/signup/route';
import { POST as partnerSignup } from '@/app/api/auth/partner/signup/route';
import { DUPLICATE_ACCOUNT_MESSAGE } from '@/lib/signup-identity';

// A base64 payload the schema accepts as a selfie (length is what it bounds).
const SELFIE = 'data:image/jpeg;base64,' + 'A'.repeat(400) + '\\n' + '/'.repeat(400);

const customerBody = {
  fullName: 'Adaeze Okonkwo',
  email: 'ada@example.com',
  phone: '08012345678',
  password: 'password123',
  confirmPassword: 'password123',
};

const riderBody = {
  fullName: 'Musa John',
  email: 'musa@example.com',
  phone: '08012345678',
  address: '14 Upu Road, Otukpo',
  nin: '12345678901',
  selfie: SELFIE,
  password: 'password123',
  confirmPassword: 'password123',
};

const partnerBody = {
  businessName: 'Sparkle Laundry Hub',
  ownerName: 'Jane Partner',
  email: 'jane@example.com',
  phone: '08012345678',
  address: '24 Commercial Avenue, Otukpo',
  nin: '12345678901',
  selfie: SELFIE,
  cacNumber: '1261103',
  openingTime: '08:00',
  closingTime: '18:00',
  daysOfOpening: ['Mon', 'Tue'],
  password: 'password123',
  confirmPassword: 'password123',
};

function post(url: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
    body: JSON.stringify(body),
  });
}

describe('one account per person across every signup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.user.findFirst.mockResolvedValue(null);
    db.user.create.mockResolvedValue({
      id: 'u-new',
      fullName: 'New User',
      email: 'new@example.com',
      phone: '08012345678',
      role: 'CUSTOMER',
    });
    liveness.checkSignupLiveness.mockResolvedValue({
      result: 'VERIFIED',
      verifiedName: 'Musa John',
      score: 91,
    });
    dojah.verifyCompany.mockResolvedValue({ verified: true, companyName: 'SPARKLE LAUNDRY HUB' });
  });

  describe.each([
    ['customer', customerSignup, customerBody, '/api/auth/customer/signup'],
    ['rider', riderSignup, riderBody, '/api/auth/rider/signup'],
    ['partner', partnerSignup, partnerBody, '/api/auth/partner/signup'],
  ] as const)('%s signup', (_role, handler, body, url) => {
    it('refuses when any of email, phone or NIN already belongs to an account', async () => {
      db.user.findFirst.mockResolvedValue({ id: 'existing-account' });

      const res = await handler(post(url, body));

      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.error).toBe(DUPLICATE_ACCOUNT_MESSAGE);
      // Nothing was written.
      expect(db.user.create).not.toHaveBeenCalled();
    });

    it('answers identically whichever key matched — the response cannot be used to discover accounts', async () => {
      db.user.findFirst.mockResolvedValue({ id: 'existing-account' });
      const first = await (await handler(post(url, body))).json();

      db.user.findFirst.mockResolvedValue({ id: 'a-different-existing-account' });
      const second = await (await handler(post(url, body))).json();

      expect(first).toEqual(second);
      // And the message names no role, no email, no phone.
      expect(JSON.stringify(first)).not.toMatch(/customer|rider|partner|@/i);
    });

    it('the duplicate check looks at all three keys, lower-cased and normalised', async () => {
      db.user.findFirst.mockResolvedValue(null);

      const res = await handler(post(url, body));

      expect(res.status).toBe(201);
      const lookup = db.user.findFirst.mock.calls[0][0];
      const or = lookup.where.OR as Array<Record<string, string>>;
      expect(or).toContainEqual({ email: body.email.toLowerCase() });
      expect(or).toContainEqual({ phoneKey: '2348012345678' });
      if ('nin' in body) {
        // The fingerprint is derived, not the NIN itself, and carries no digits.
        const ninEntry = or.find((clause) => 'ninFingerprint' in clause);
        expect(ninEntry).toBeDefined();
        expect(ninEntry!.ninFingerprint).not.toContain(body.nin);
      }
    });

    it('turns a race-condition unique violation into the same generic answer', async () => {
      db.user.findFirst.mockResolvedValue(null);
      const violation = Object.assign(new Error('unique constraint'), { code: 'P2002' });
      db.user.create.mockRejectedValue(violation);

      const res = await handler(post(url, body));

      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(DUPLICATE_ACCOUNT_MESSAGE);
    });
  });

  it('a partner cannot reuse a phone already used by a rider account', async () => {
    // The pre-check is role-agnostic: it only asks whether the key exists.
    db.user.findFirst.mockResolvedValue({ id: 'the-rider-account' });

    const res = await partnerSignup(post('/api/auth/partner/signup', partnerBody));

    expect(res.status).toBe(409);
  });

  it('stores the email lower-cased and the phone key on the new account', async () => {
    const res = await customerSignup(
      post('/api/auth/customer/signup', {
        ...customerBody,
        email: '  Ada@Example.COM ',
      })
    );

    expect(res.status).toBe(201);
    const create = db.user.create.mock.calls[0][0].data;
    expect(create.email).toBe('ada@example.com');
    expect(create.phoneKey).toBe('2348012345678');
  });
});

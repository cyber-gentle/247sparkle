import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rider: { findUnique: vi.fn(), update: vi.fn() },
  auditLog: { create: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ default: db }));

const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger }));

const uploadImageBuffer = vi.hoisted(() => vi.fn());
vi.mock('@/lib/cloudinary', () => ({ uploadImageBuffer }));

import {
  MAX_ATTEMPTS_PER_DAY,
  resetRiderAttempts,
  resolveRiderReview,
  verifyRiderIdentity,
} from '@/lib/rider-verification';

const NIN = '70123456789';
// A real JPEG payload starts "/9j/"; the guard refuses anything else.
const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAg';
const SELFIE = JPEG + 'A'.repeat(200);
const REGISTRY_PHOTO = JPEG + 'B'.repeat(200);

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function rider(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    verificationAttempts: 0,
    lastVerificationAt: null,
    user: { fullName: 'Musa John' },
    ...overrides,
  };
}

function ninEntity(score: number, first = 'MUSA', last = 'JOHN') {
  return {
    entity: {
      firstname: first,
      surname: last,
      selfie_verification: { confidence_value: score, match: score >= 60 },
    },
  };
}

describe('rider NIN + selfie verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DOJAH_APP_ID = 'app';
    process.env.DOJAH_SECRET_KEY = 'secret';
    db.rider.update.mockResolvedValue({});
    db.auditLog.create.mockResolvedValue({});
  });

  afterEach(() => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  it('verifies a strong face match', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(ninEntity(92))));

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.status).toBe('VERIFIED');
    expect(result.score).toBe(92);
    expect(db.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          verificationStatus: 'VERIFIED',
          ninVerifiedAt: expect.any(Date),
        }),
      })
    );
  });

  it('sends a borderline match to a human instead of rejecting it', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(ninEntity(68))));

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.status).toBe('PENDING_REVIEW');
    expect(result.score).toBe(68);
    expect(result.reason).toMatch(/borderline/i);
    // A review case must NOT be recorded as verified.
    expect(db.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          verificationStatus: 'PENDING_REVIEW',
          ninVerifiedAt: null,
        }),
      })
    );
  });

  it('fails a weak match outright', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(ninEntity(31))));

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.status).toBe('FAILED');
    expect(result.reason).toContain('did not match');
  });

  it('fails when the NIN belongs to somebody else, even if the face matches it', async () => {
    db.rider.findUnique.mockResolvedValue(rider({ user: { fullName: 'Musa John' } }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(ninEntity(99, 'ADA', 'OBI'))));

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    // The selfie matched ITS OWN photo perfectly — but it is the wrong person.
    expect(result.status).toBe('FAILED');
    expect(result.reason).toContain('NAME_MISMATCH');
  });

  it('sets the threshold below Dojah’s strict default so the band is ours', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(ninEntity(80)));
    vi.stubGlobal('fetch', fetchMock);

    await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.threshold).toBe(60);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/v1/kyc/nin/verify');
  });

  it('stores the NIMC photo as a Cloudinary URL, not inline bytes', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { ...ninEntity(90).entity, image: REGISTRY_PHOTO } })
        )
    );
    uploadImageBuffer.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/image/upload/riders/musa.jpg',
      publicId: 'riders/musa',
      simulated: false,
    });

    await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    // The rider row points at an image; it does not contain one.
    expect(db.rider.update).toHaveBeenLastCalledWith({
      where: { id: 'r1' },
      data: { facePhotoUrl: 'https://res.cloudinary.com/demo/image/upload/riders/musa.jpg' },
    });
  });

  it('passes the detected media type through to storage', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { ...ninEntity(90).entity, image: REGISTRY_PHOTO } })
        )
    );
    uploadImageBuffer.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/x.jpg',
      publicId: 'x',
      simulated: false,
    });

    await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(uploadImageBuffer).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({ folder: '247sparkle/riders', contentType: 'image/jpeg' })
    );
  });

  it('a storage failure leaves the rider verified without an avatar', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { ...ninEntity(90).entity, image: REGISTRY_PHOTO } })
        )
    );
    uploadImageBuffer.mockRejectedValue(new Error('cloudinary down'));

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    // The identity check stands: a missing avatar is not a failed check.
    expect(result.status).toBe('VERIFIED');
    expect(db.rider.update).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalled();
  });

  it('never stores the dev data-URI fallback', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { ...ninEntity(90).entity, image: REGISTRY_PHOTO } })
        )
    );
    uploadImageBuffer.mockResolvedValue({
      url: 'data:image/jpeg;base64,' + 'C'.repeat(500),
      publicId: 'simulated_1',
      simulated: true,
    });

    await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(db.rider.update).toHaveBeenCalledTimes(1);
    expect(db.rider.update.mock.calls[0][0].data).not.toHaveProperty('facePhotoUrl');
  });

  it('stops a rider burning the wallet after the daily cap', async () => {
    db.rider.findUnique.mockResolvedValue(
      rider({ verificationAttempts: MAX_ATTEMPTS_PER_DAY, lastVerificationAt: new Date() })
    );
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.reason).toBe('TOO_MANY_ATTEMPTS');
    // No paid call is made at all.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('resets the cap the next day', async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
    db.rider.findUnique.mockResolvedValue(
      rider({ verificationAttempts: MAX_ATTEMPTS_PER_DAY, lastVerificationAt: twoDaysAgo })
    );
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(ninEntity(90)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.status).toBe('VERIFIED');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('reports an empty wallet as a reason, not a rejection of the rider', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 402 })));

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.status).toBe('FAILED');
    expect(result.reason).toBe('WALLET_EMPTY');
  });

  it('does not charge a rider an attempt when verification is unconfigured', async () => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
    db.rider.findUnique.mockResolvedValue(rider({ verificationAttempts: 0 }));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(result.reason).toContain('not configured');
    expect(fetchMock).not.toHaveBeenCalled();
    // No write at all: the rider's status and attempt count stay as they were.
    expect(db.rider.update).not.toHaveBeenCalled();
  });

  it('refunds the attempt when the provider itself is at fault', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 500 })));

    await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(db.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ verificationAttempts: 0 }),
      })
    );
  });

  it('charges the attempt when the rider’s own face genuinely failed', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(ninEntity(31))));

    await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: SELFIE });

    expect(db.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ verificationAttempts: 1 }),
      })
    );
  });

  it('rejects a malformed NIN without spending a call', async () => {
    db.rider.findUnique.mockResolvedValue(rider());
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyRiderIdentity('u1', { nin: '123', selfieBase64: SELFIE });

    expect(result.reason).toBe('INVALID_NIN');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('admin review of a borderline case', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.rider.update.mockResolvedValue({});
    db.auditLog.create.mockResolvedValue({});
  });

  it('approving marks the rider VERIFIED and audits who did it', async () => {
    const result = await resolveRiderReview('r1', 'APPROVE', 'admin-1');

    expect(result.status).toBe('VERIFIED');
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'RIDER_VERIFICATION_REVIEW_APPROVE',
        userId: 'admin-1',
      }),
    });
  });

  it('rejecting does not set a verified timestamp', async () => {
    await resolveRiderReview('r1', 'REJECT', 'admin-1');

    expect(db.rider.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: expect.objectContaining({ verificationStatus: 'FAILED', ninVerifiedAt: null }),
    });
  });
});

describe('selfie payload guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DOJAH_APP_ID = 'app';
    process.env.DOJAH_SECRET_KEY = 'secret';
    db.rider.update.mockResolvedValue({});
    db.auditLog.create.mockResolvedValue({});
  });

  afterEach(() => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  it.each([
    ['a JPEG', JPEG],
    ['a JPEG behind a data: prefix', 'data:image/jpeg;base64,' + JPEG],
    [
      'a PNG',
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    ],
    ['a WEBP', 'UklGRhIAAABXRUJQVlA4TAYAAAAA'],
  ])('accepts %s', async (_label, selfie) => {
    db.rider.findUnique.mockResolvedValue(rider());
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(ninEntity(90)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: selfie });

    expect(result.status).toBe('VERIFIED');
  });

  it.each([
    ['plain text', 'hello there this is not an image at all'],
    ['a PDF', 'JVBERi0xLjQKJcOkw7zDtsOfCjIgMCBvYmoK'],
  ])('refuses %s without spending a paid call', async (_label, selfie) => {
    db.rider.findUnique.mockResolvedValue(rider());
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyRiderIdentity('u1', { nin: NIN, selfieBase64: selfie });

    expect(result.status).toBe('FAILED');
    expect(result.reason).toBe('NO_SELFIE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('an admin can unstick a rider who is out of attempts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DOJAH_APP_ID = 'app';
    process.env.DOJAH_SECRET_KEY = 'secret';
    db.auditLog.create.mockResolvedValue({});
  });

  afterEach(() => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
  });

  it('clears the counter and audits it', async () => {
    db.rider.update.mockResolvedValue({ verificationAttempts: 0 });

    await resetRiderAttempts('r1', 'admin-1', 'camera problem');

    expect(db.rider.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { verificationAttempts: 0, lastVerificationAt: null },
      select: { verificationAttempts: true },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'RIDER_VERIFICATION_ATTEMPTS_RESET',
        entityId: 'r1',
        userId: 'admin-1',
      }),
    });
  });

  it('does not turn a failed check into a pass', async () => {
    db.rider.update.mockResolvedValue({ verificationAttempts: 0 });

    await resetRiderAttempts('r1', 'admin-1');

    const data = db.rider.update.mock.calls[0][0].data;
    // Resetting the count must never touch the verdict itself.
    expect(data).not.toHaveProperty('verificationStatus');
    expect(data).not.toHaveProperty('ninVerifiedAt');
  });
});

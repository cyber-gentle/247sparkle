import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  quotation: {
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

const authLib = vi.hoisted(() => ({
  requireRole: vi.fn(),
}));

const rateLimitLib = vi.hoisted(() => ({
  rateLimitRequest: vi.fn().mockResolvedValue(null),
  RATE_LIMIT_POLICIES: { quotationSubmission: {}, mutation: {} },
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({ requireRole: authLib.requireRole }));
vi.mock('@/lib/api-rate-limit', () => ({
  rateLimitRequest: rateLimitLib.rateLimitRequest,
  RATE_LIMIT_POLICIES: rateLimitLib.RATE_LIMIT_POLICIES,
}));

import { GET as listQuotations, POST as submitQuotation } from '@/app/api/quotations/route';
import { PUT as updateQuotation } from '@/app/api/quotations/[id]/route';

function jsonRequest(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:4028${url}`, {
    method,
    ...(body !== undefined
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
}

const VALID_SUBMISSION = {
  serviceType: 'office_cleaning',
  contactName: 'Adaeze Okonkwo',
  address: '12 Ochacho Avenue, Otukpo, Benue State',
  phone: '09039661885',
  email: 'adaeze@example.com',
  message: 'We need weekly office cleaning for a two-floor suite.',
};

describe('public quotation submission (POST /api/quotations)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitLib.rateLimitRequest.mockResolvedValue(null);
  });

  it('stores a valid submission', async () => {
    db.quotation.create.mockResolvedValue({ id: 'q1' });

    const response = await submitQuotation(
      jsonRequest('/api/quotations', 'POST', VALID_SUBMISSION)
    );

    expect(response.status).toBe(201);
    expect(db.quotation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ...VALID_SUBMISSION, businessName: null, status: 'NEW' }),
    });
  });

  it('rate-limits before validation or any database write', async () => {
    rateLimitLib.rateLimitRequest.mockResolvedValue(
      new NextResponse(JSON.stringify({ error: 'Too many requests' }), { status: 429 })
    );

    const response = await submitQuotation(
      jsonRequest('/api/quotations', 'POST', VALID_SUBMISSION)
    );

    expect(response.status).toBe(429);
    expect(rateLimitLib.rateLimitRequest).toHaveBeenCalledWith(
      expect.anything(),
      'quotation-submission',
      rateLimitLib.RATE_LIMIT_POLICIES.quotationSubmission
    );
    expect(db.quotation.create).not.toHaveBeenCalled();
  });

  it('rejects an invalid email, oversized payload, or unknown serviceType without persisting', async () => {
    for (const bad of [
      { ...VALID_SUBMISSION, email: 'not-an-email' },
      { ...VALID_SUBMISSION, message: 'x'.repeat(2001) },
      { ...VALID_SUBMISSION, serviceType: 'car_wash' },
      { ...VALID_SUBMISSION, contactName: 'x' }, // too short
    ]) {
      const response = await submitQuotation(jsonRequest('/api/quotations', 'POST', bad));
      expect(response.status).toBe(400);
    }
    expect(db.quotation.create).not.toHaveBeenCalled();
  });

  it('rejects a non-string type instead of coercing it', async () => {
    const response = await submitQuotation(
      jsonRequest('/api/quotations', 'POST', { ...VALID_SUBMISSION, phone: { $gt: '' } })
    );

    expect(response.status).toBe(400);
    expect(db.quotation.create).not.toHaveBeenCalled();
  });
});

describe('admin quotation handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authLib.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'admin-1', role: 'ADMIN' },
    });
  });

  it('authorizes the listing through requireRole, not a spoofable header', async () => {
    db.quotation.findMany.mockResolvedValue([]);

    const response = await listQuotations(jsonRequest('/api/quotations', 'GET'));

    expect(response.status).toBe(200);
    expect(authLib.requireRole).toHaveBeenCalledWith(expect.anything(), ['ADMIN']);
  });

  it('rejects a non-admin session for listing and updates', async () => {
    authLib.requireRole.mockResolvedValue({
      ok: false,
      response: new NextResponse(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
    });

    const list = await listQuotations(jsonRequest('/api/quotations', 'GET'));
    const update = await updateQuotation(
      jsonRequest('/api/quotations/q1', 'PUT', { status: 'responded' }),
      {
        params: Promise.resolve({ id: 'q1' }),
      }
    );

    expect(list.status).toBe(403);
    expect(update.status).toBe(403);
    expect(db.quotation.findMany).not.toHaveBeenCalled();
    expect(db.quotation.update).not.toHaveBeenCalled();
  });

  it('stores the same casing that creation writes', async () => {
    // The bug this pins down: creation wrote 'NEW' while this endpoint only
    // accepted lowercase values, so no quotation could ever leave NEW.
    db.quotation.update.mockResolvedValue({ id: 'q1', status: 'RESPONDED' });

    const response = await updateQuotation(
      jsonRequest('/api/quotations/q1', 'PUT', { status: 'RESPONDED' }),
      { params: Promise.resolve({ id: 'q1' }) }
    );

    expect(response.status).toBe(200);
    expect(db.quotation.update).toHaveBeenCalledWith({
      where: { id: 'q1' },
      data: expect.objectContaining({ status: 'RESPONDED', respondedAt: expect.any(Date) }),
    });
  });

  it('accepts a lowercase status from a client and normalises it', async () => {
    db.quotation.update.mockResolvedValue({ id: 'q1', status: 'CONVERTED' });

    const response = await updateQuotation(
      jsonRequest('/api/quotations/q1', 'PUT', { status: 'converted' }),
      { params: Promise.resolve({ id: 'q1' }) }
    );

    expect(response.status).toBe(200);
    expect(db.quotation.update).toHaveBeenCalledWith({
      where: { id: 'q1' },
      data: expect.objectContaining({ status: 'CONVERTED' }),
    });
  });

  it('clears respondedAt when a quotation is put back to NEW', async () => {
    db.quotation.update.mockResolvedValue({ id: 'q1', status: 'NEW' });

    await updateQuotation(jsonRequest('/api/quotations/q1', 'PUT', { status: 'NEW' }), {
      params: Promise.resolve({ id: 'q1' }),
    });

    expect(db.quotation.update).toHaveBeenCalledWith({
      where: { id: 'q1' },
      data: expect.objectContaining({ status: 'NEW', respondedAt: null }),
    });
  });

  it('rejects an unknown status without touching the database', async () => {
    const response = await updateQuotation(
      jsonRequest('/api/quotations/q1', 'PUT', { status: 'deleted' }),
      { params: Promise.resolve({ id: 'q1' }) }
    );

    expect(response.status).toBe(400);
    expect(db.quotation.update).not.toHaveBeenCalled();
  });

  it('404s an unknown quotation id', async () => {
    db.quotation.update.mockRejectedValue(Object.assign(new Error('not found'), { code: 'P2025' }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await updateQuotation(
      jsonRequest('/api/quotations/missing', 'PUT', { status: 'responded' }),
      { params: Promise.resolve({ id: 'missing' }) }
    );

    expect(response.status).toBe(404);
  });
});

describe('quotation status contract', () => {
  it('creation and update agree on the canonical casing', async () => {
    const { DEFAULT_QUOTATION_STATUS, QUOTATION_STATUSES } = await import('@/lib/quotation-status');

    expect(QUOTATION_STATUSES).toContain(DEFAULT_QUOTATION_STATUS);
    // Creation must produce a value the update endpoint accepts unchanged.
    const { parseQuotationStatus } = await import('@/lib/quotation-status');
    expect(parseQuotationStatus(DEFAULT_QUOTATION_STATUS)).toBe(DEFAULT_QUOTATION_STATUS);
  });

  it('normalises any casing and rejects nonsense', async () => {
    const { parseQuotationStatus } = await import('@/lib/quotation-status');

    expect(parseQuotationStatus('new')).toBe('NEW');
    expect(parseQuotationStatus(' Responded ')).toBe('RESPONDED');
    expect(parseQuotationStatus('CONVERTED')).toBe('CONVERTED');
    expect(parseQuotationStatus('deleted')).toBeNull();
    expect(parseQuotationStatus(42)).toBeNull();
    expect(parseQuotationStatus(undefined)).toBeNull();
  });
});

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rider: { findUnique: vi.fn(), update: vi.fn() } }));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
const routing = vi.hoisted(() => ({ acceptRiderOffer: vi.fn(), declineRiderOffer: vi.fn() }));
const integrity = vi.hoisted(() => ({ assignRiderToPaidOrder: vi.fn() }));
const notifications = vi.hoisted(() => ({ notifyOrderStatusChange: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);
vi.mock('@/lib/api-rate-limit', () => ({
  rateLimitRequest: vi.fn().mockResolvedValue(null),
  RATE_LIMIT_POLICIES: { mutation: {} },
}));
vi.mock('@/lib/rider-routing', () => routing);
vi.mock('@/lib/order-integrity', () => integrity);
vi.mock('@/lib/order-notifications', () => notifications);

import { PUT as respond } from '@/app/api/riders/jobs/[id]/respond/route';
import { POST as claim } from '@/app/api/riders/jobs/[id]/accept/route';

const params = { params: Promise.resolve({ id: 'order-1' }) };

function put(body: unknown) {
  return new NextRequest('http://localhost/api/riders/jobs/order-1/respond', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PUT /api/riders/jobs/[id]/respond', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'rider-user', role: 'RIDER' },
    });
    db.rider.findUnique.mockResolvedValue({ id: 'rider-1', approvalStatus: 'APPROVED' });
    routing.acceptRiderOffer.mockResolvedValue({ id: 'order-1', status: 'RIDER_ASSIGNED' });
    routing.declineRiderOffer.mockResolvedValue({ declined: true });
  });

  it('accepts an offered job for this rider', async () => {
    const response = await respond(put({ action: 'ACCEPT' }), params);

    expect(response.status).toBe(200);
    expect(routing.acceptRiderOffer).toHaveBeenCalledWith({
      orderId: 'order-1',
      riderId: 'rider-1',
      actorUserId: 'rider-user',
    });
  });

  it('declines an offered job and passes the reason on', async () => {
    const response = await respond(put({ action: 'DECLINE', reason: 'Too far' }), params);

    expect(response.status).toBe(200);
    expect(routing.declineRiderOffer).toHaveBeenCalledWith({
      orderId: 'order-1',
      riderId: 'rider-1',
      actorUserId: 'rider-user',
      reason: 'Too far',
    });
  });

  it('answers 409 when the job is no longer waiting for this rider', async () => {
    routing.acceptRiderOffer.mockResolvedValue(null);
    routing.declineRiderOffer.mockResolvedValue({ declined: false });

    expect((await respond(put({ action: 'ACCEPT' }), params)).status).toBe(409);
    expect((await respond(put({ action: 'DECLINE' }), params)).status).toBe(409);
  });

  it('refuses a rider who is not approved', async () => {
    db.rider.findUnique.mockResolvedValue({ id: 'rider-1', approvalStatus: 'PENDING' });

    const response = await respond(put({ action: 'ACCEPT' }), params);

    expect(response.status).toBe(403);
    expect(routing.acceptRiderOffer).not.toHaveBeenCalled();
  });

  it('rejects an unknown action', async () => {
    const response = await respond(put({ action: 'MAYBE' }), params);

    expect(response.status).toBe(400);
    expect(routing.acceptRiderOffer).not.toHaveBeenCalled();
  });

  it('only a rider session can answer', async () => {
    auth.requireRole.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
    });

    const response = await respond(put({ action: 'ACCEPT' }), params);

    expect(response.status).toBe(403);
    expect(routing.acceptRiderOffer).not.toHaveBeenCalled();
  });
});

describe('POST /api/riders/jobs/[id]/accept (claiming from the open list)', () => {
  it('commits the rider at once, because claiming is accepting', async () => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'rider-user', role: 'RIDER' },
    });
    db.rider.findUnique.mockResolvedValue({
      id: 'rider-1',
      approvalStatus: 'APPROVED',
      availabilityStatus: 'WORKING',
    });
    integrity.assignRiderToPaidOrder.mockResolvedValue({
      id: 'order-1',
      status: 'RIDER_ASSIGNED',
      customer: { user: { fullName: 'C', phone: '0' } },
    });

    const response = await claim(
      new NextRequest('http://localhost/api/riders/jobs/order-1/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 'order-1' }),
      }),
      params
    );

    expect(response.status).toBe(200);
    expect(integrity.assignRiderToPaidOrder).toHaveBeenCalledWith(
      expect.objectContaining({ riderId: 'rider-1', accepted: true })
    );
  });
});

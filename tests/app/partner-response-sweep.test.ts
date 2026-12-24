import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const expiry = vi.hoisted(() => ({ expirePartnerResponses: vi.fn() }));

const riders = vi.hoisted(() => ({
  sweepReturnDeliveries: vi.fn(),
  expireRiderOffers: vi.fn(),
}));

vi.mock('@/lib/partner-response-expiry', () => expiry);
const dropoffs = vi.hoisted(() => ({ sweepOrdersWithoutShop: vi.fn() }));

vi.mock('@/lib/rider-routing', () => riders);
vi.mock('@/lib/dropoff', () => dropoffs);

import { POST } from '@/app/api/cron/partner-responses/route';

function request(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/cron/partner-responses', {
    method: 'POST',
    headers,
  });
}

const ORIGINAL_ENV = process.env.CRON_SECRET;

describe('POST /api/cron/partner-responses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'sweep-secret';
    expiry.expirePartnerResponses.mockResolvedValue({
      examined: 3,
      rerouted: 2,
      unassigned: 1,
      skipped: 0,
    });
    dropoffs.sweepOrdersWithoutShop.mockResolvedValue({ examined: 1, routed: 1, stillWaiting: 0 });
    riders.expireRiderOffers.mockResolvedValue({ examined: 4, moved: 3 });
    riders.sweepReturnDeliveries.mockResolvedValue({ examined: 2, assigned: 1, stillWaiting: 1 });
  });

  afterEach(() => {
    if (ORIGINAL_ENV === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = ORIGINAL_ENV;
  });

  it('runs for a caller holding the cron secret', async () => {
    const response = await POST(request({ 'x-cron-secret': 'sweep-secret' }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ examined: 3, rerouted: 2, unassigned: 1 });
  });

  it('moves on offers whose rider did not answer in time', async () => {
    const response = await POST(request({ 'x-cron-secret': 'sweep-secret' }));

    expect(riders.expireRiderOffers).toHaveBeenCalledTimes(1);
    expect((await response.json()).riderOffers).toEqual({ examined: 4, moved: 3 });
  });

  it('offers paid drop-off orders that no shop holds', async () => {
    const response = await POST(request({ 'x-cron-secret': 'sweep-secret' }));

    expect(dropoffs.sweepOrdersWithoutShop).toHaveBeenCalledTimes(1);
    expect((await response.json()).waitingForShop).toEqual({
      examined: 1,
      routed: 1,
      stillWaiting: 0,
    });
  });

  it('also retries ready orders that still have no rider', async () => {
    const response = await POST(request({ 'x-cron-secret': 'sweep-secret' }));

    expect(riders.sweepReturnDeliveries).toHaveBeenCalledTimes(1);
    expect((await response.json()).returnDeliveries).toEqual({
      examined: 2,
      assigned: 1,
      stillWaiting: 1,
    });
  });

  it('runs for an admin session', async () => {
    const response = await POST(request({ 'x-user-role': 'ADMIN' }));

    expect(response.status).toBe(200);
    expect(expiry.expirePartnerResponses).toHaveBeenCalled();
  });

  it('refuses the wrong secret', async () => {
    const response = await POST(request({ 'x-cron-secret': 'guess' }));

    expect(response.status).toBe(401);
    expect(expiry.expirePartnerResponses).not.toHaveBeenCalled();
  });

  it('refuses when no secret is configured at all', async () => {
    delete process.env.CRON_SECRET;

    const response = await POST(request({ 'x-cron-secret': '' }));

    expect(response.status).toBe(401);
    expect(expiry.expirePartnerResponses).not.toHaveBeenCalled();
  });

  it('refuses a non-admin caller with no secret', async () => {
    const response = await POST(request({ 'x-user-role': 'PARTNER' }));

    expect(response.status).toBe(401);
  });

  it('reports a failure instead of a false success', async () => {
    expiry.expirePartnerResponses.mockRejectedValue(new Error('db down'));

    const response = await POST(request({ 'x-cron-secret': 'sweep-secret' }));

    expect(response.status).toBe(500);
  });
});

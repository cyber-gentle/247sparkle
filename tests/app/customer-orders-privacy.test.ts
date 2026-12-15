import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ customer: { findUnique: vi.fn() }, order: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ default: db }));
import { GET } from '@/app/api/orders/route';

const request = (role: string, user = 'user-1') =>
  new NextRequest('http://localhost/api/orders', {
    headers: { 'x-user-id': user, 'x-user-email': 'person@example.test', 'x-user-role': role },
  });

describe('customer order list privacy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.customer.findUnique.mockResolvedValue({ id: 'customer-1' });
  });
  it('lists a finished drop-off as collected, without sending the pickup option itself', async () => {
    db.order.findMany.mockResolvedValue([
      {
        id: 'order-1',
        serviceType: 'LAUNDRY',
        status: 'COMPLETED',
        pickupOption: 'PARTNER_DROPOFF',
        paymentStatus: 'PAID',
        totalAmount: 1000,
        createdAt: new Date(),
        items: [],
      },
    ]);
    const body = await (await GET(request('CUSTOMER'))).json();
    expect(body.orders[0].status).toBe('COLLECTED');
    expect(body.orders[0]).not.toHaveProperty('pickupOption');
  });
  it('returns only customer fields and a simplified status even if database results include sensitive fields', async () => {
    db.order.findMany.mockResolvedValue([
      {
        id: 'order-1',
        serviceType: 'LAUNDRY',
        status: 'RIDER_ASSIGNED',
        paymentStatus: 'PAID',
        totalAmount: 1000,
        createdAt: new Date(),
        riderId: 'secret-rider',
        partnerId: 'secret-partner',
        paystackCheckoutUrl: 'secret-url',
        pickupLatitude: 22.5,
        rider: { phone: '0800' },
        items: [
          {
            id: 'item-1',
            itemName: 'Shirt',
            quantity: 1,
            unitPrice: 1000,
            subtotal: 1000,
            isWhiteGroup: false,
            internalSecret: 'hidden',
          },
        ],
      },
    ]);
    const response = await GET(request('CUSTOMER'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.orders[0].status).toBe('IN_PROGRESS');
    expect(body.orders[0].items[0].itemName).toBe('Shirt');
    expect(JSON.stringify(body)).not.toMatch(
      /RIDER_ASSIGNED|secret-rider|secret-partner|secret-url|pickupLatitude|0800|internalSecret/
    );
    expect(db.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { customerId: 'customer-1' }, select: expect.any(Object) })
    );
  });
  it('rejects non-customers', async () => {
    const response = await GET(request('RIDER'));
    expect(response.status).toBe(403);
    expect(db.order.findMany).not.toHaveBeenCalled();
  });
});

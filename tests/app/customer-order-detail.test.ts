import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  order: {
    findUnique: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ default: db }));

// The route reads identity from the middleware-injected x-user-* headers.
import { GET as getOrderDetails } from '@/app/api/orders/[id]/route';

function customerRequest() {
  return new NextRequest('http://localhost/api/orders/order-1', {
    headers: {
      'x-user-id': 'customer-user',
      'x-user-email': 'ada@test',
      'x-user-role': 'CUSTOMER',
    },
  });
}

function routeParams(id = 'order-1') {
  return { params: Promise.resolve({ id }) };
}

function orderRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    serviceType: 'LAUNDRY',
    status: 'OUT_FOR_DELIVERY',
    paymentStatus: 'PAID',
    totalAmount: 5000,
    createdAt: new Date('2026-09-08T10:00:00Z'),
    pickupOption: 'HOME_PICKUP',
    pickupAddress: '12 Upu Road, Otukpo',
    deliveryAddress: '45 GRA, Otukpo',
    scheduledDate: null,
    scheduledTime: null,
    items: [],
    customer: {
      id: 'customer-1',
      userId: 'customer-user',
      user: { fullName: 'Ada Okonkwo', email: 'ada@test', phone: '09012345678' },
    },
    rider: {
      id: 'rider-1',
      userId: 'rider-user',
      availabilityStatus: 'WORKING',
      currentLatitude: 7.2081,
      currentLongitude: 8.1558,
      lastLocationUpdate: new Date('2026-09-08T12:30:00Z'),
      user: { fullName: 'Test Rider', phone: '08034567890' },
    },
    partner: null,
    certificate: null,
    ...overrides,
  };
}

describe('GET /api/orders/[id] (order detail payload)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns only rider contact details and a simplified status to the order owner', async () => {
    db.order.findUnique.mockResolvedValue(
      orderRecord({
        partner: {
          id: 'partner-1',
          businessName: 'Test',
          address: 'address',
          user: { phone: '0800' },
        },
      })
    );
    const response = await getOrderDetails(customerRequest(), routeParams());
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.order.status).toBe('IN_PROGRESS');
    expect(data.order.progressStage).toBe('IN_PROGRESS');
    expect(data.order.rider).toEqual({ fullName: 'Test Rider', phone: '08034567890' });
    expect(data.order).not.toHaveProperty('partner');
    expect(JSON.stringify(data.order)).not.toContain('OUT_FOR_DELIVERY');
    expect(JSON.stringify(data.order)).not.toContain('7.2081');
  });

  it('no longer returns anything that would prompt the customer to save an address', async () => {
    db.order.findUnique.mockResolvedValue(orderRecord());

    const response = await getOrderDetails(customerRequest(), routeParams());
    const data = await response.json();

    expect(response.status).toBe(200);
    // Addresses are only saved when the customer adds one on their profile.
    expect(data.order).not.toHaveProperty('addressSaved');
    expect(data.order).not.toHaveProperty('savedAddressLabel');
  });

  it('returns no rider contact when none is assigned', async () => {
    db.order.findUnique.mockResolvedValue(orderRecord({ rider: null }));
    const response = await getOrderDetails(customerRequest(), routeParams());
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.order.rider).toBeNull();
  });

  it('keeps operational status and rider details available to an administrator', async () => {
    db.order.findUnique.mockResolvedValue(orderRecord());
    const request = new NextRequest('http://localhost/api/orders/order-1', {
      headers: { 'x-user-id': 'admin-user', 'x-user-email': 'admin@test', 'x-user-role': 'ADMIN' },
    });
    const response = await getOrderDetails(request, routeParams());
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.order.status).toBe('OUT_FOR_DELIVERY');
    // Rider GPS is no longer collected or shown to anyone.
    expect(JSON.stringify(data.order)).not.toContain('7.2081');
  });

  it('shows a safe order-placed stage for a pending order', async () => {
    db.order.findUnique.mockResolvedValue(orderRecord({ status: 'PAID_UNASSIGNED' }));
    const response = await getOrderDetails(customerRequest(), routeParams());
    const data = await response.json();
    expect(data.order.status).toBe('IN_PROGRESS');
    expect(data.order.progressStage).toBe('ORDER_PLACED');
    expect(JSON.stringify(data.order)).not.toContain('PAID_UNASSIGNED');
  });

  it('forbids a customer from reading another customer order', async () => {
    db.order.findUnique.mockResolvedValue(orderRecord());

    const request = new NextRequest('http://localhost/api/orders/order-1', {
      headers: {
        'x-user-id': 'someone-else',
        'x-user-email': 'other@test',
        'x-user-role': 'CUSTOMER',
      },
    });

    const response = await getOrderDetails(request, routeParams());

    expect(response.status).toBe(403);
  });

  it('rejects unauthenticated requests', async () => {
    const request = new NextRequest('http://localhost/api/orders/order-1');

    const response = await getOrderDetails(request, routeParams());

    expect(response.status).toBe(401);
  });

  it('hides totalAmount and item prices from riders, exposing only taskFee', async () => {
    db.order.findUnique.mockResolvedValue(
      orderRecord({
        totalAmount: 9500,
        items: [{ id: 'item-1', itemName: 'Shirt', quantity: 3, unitPrice: 1500, subtotal: 4500 }],
        commissions: [{ riderId: 'rider-1', amount: 200 }],
      })
    );

    const riderRequest = new NextRequest('http://localhost/api/orders/order-1', {
      headers: {
        'x-user-id': 'rider-user',
        'x-user-email': 'rider@test',
        'x-user-role': 'RIDER',
      },
    });

    const response = await getOrderDetails(riderRequest, routeParams());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.order.totalAmount).toBeUndefined();
    expect(data.order.status).toBe('OUT_FOR_DELIVERY');
    expect(data.order.taskFee).toBe(200);
    expect(data.order.items[0]).toEqual({
      id: 'item-1',
      itemName: 'Shirt',
      quantity: 3,
      unitPrice: undefined,
      subtotal: undefined,
      isWhiteGroup: undefined,
    });
  });

  describe('drop-off orders', () => {
    const shop = {
      id: 'partner-1',
      businessName: 'Sparkle Wash',
      address: '12 Allen Avenue, Ikeja',
      openingTime: '08:00',
      closingTime: '18:00',
      user: { phone: '08012345678' },
    };
    const dropoff = (overrides: Record<string, unknown> = {}) =>
      orderRecord({
        pickupOption: 'PARTNER_DROPOFF',
        rider: null,
        partner: shop,
        partnerAcceptedAt: new Date('2026-12-14T10:00:00Z'),
        ...overrides,
      });
    const fetchOrder = async () => {
      const response = await getOrderDetails(customerRequest(), routeParams());
      return (await response.json()).order;
    };

    it.each([
      ['PAID_UNASSIGNED', 'AWAITING_DROPOFF'],
      ['IN_CLEANING', 'RECEIVED'],
      ['OUT_FOR_DELIVERY', 'READY_TO_COLLECT'],
      ['COMPLETED', 'COLLECTED'],
    ])('tells the customer %s as %s, never the internal status', async (status, stage) => {
      db.order.findUnique.mockResolvedValue(dropoff({ status }));

      const order = await fetchOrder();

      expect(order.isDropoff).toBe(true);
      expect(order.dropoffStage).toBe(stage);
      expect(JSON.stringify(order)).not.toContain(status);
    });

    it('shows the shop once it has accepted', async () => {
      db.order.findUnique.mockResolvedValue(dropoff({ status: 'PAID_UNASSIGNED' }));

      expect((await fetchOrder()).dropoffShop).toEqual({
        businessName: 'Sparkle Wash',
        address: '12 Allen Avenue, Ikeja',
        phone: '08012345678',
        openingTime: '08:00',
        closingTime: '18:00',
      });
    });

    it('keeps the shop back while it can still decline', async () => {
      db.order.findUnique.mockResolvedValue(
        dropoff({ status: 'PAID_UNASSIGNED', partnerAcceptedAt: null })
      );

      const order = await fetchOrder();

      expect(order.dropoffShop).toBeNull();
      expect(JSON.stringify(order)).not.toContain('Sparkle Wash');
    });

    it('gives a cancelled drop-off no collection step', async () => {
      db.order.findUnique.mockResolvedValue(dropoff({ status: 'CANCELLED' }));

      expect((await fetchOrder()).dropoffStage).toBeNull();
    });

    it('has no drop-off stage for a home-pickup order', async () => {
      db.order.findUnique.mockResolvedValue(orderRecord());

      const order = await fetchOrder();

      expect(order.isDropoff).toBe(false);
      expect(order.dropoffStage).toBeNull();
    });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ order: { findUnique: vi.fn() } }));
const emailLib = vi.hoisted(() => ({ sendEmail: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/email', () => emailLib);
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import {
  getDropoffStatusCopy,
  notifyOrderStatusChange,
  sendDropoffInstructions,
} from '@/lib/order-notifications';

const SHOP = { businessName: 'Sparkle Wash', address: '12 Allen Avenue, Ikeja' };
const ORDER = {
  id: 'order-abcdef123456',
  serviceType: 'LAUNDRY',
  pickupOption: 'PARTNER_DROPOFF',
  partner: SHOP,
  customer: { user: { email: 'ada@example.com', fullName: 'Ada Obi' } },
};

describe('drop-off customer messages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findUnique.mockResolvedValue(ORDER);
    emailLib.sendEmail.mockResolvedValue({ delivered: true });
    process.env.NEXT_PUBLIC_SITE_URL = 'https://example.test';
  });

  it('says "ready to collect" and where, not "out for delivery"', async () => {
    await notifyOrderStatusChange(ORDER.id, 'OUT_FOR_DELIVERY');

    const message = emailLib.sendEmail.mock.calls[0][0];
    expect(message.subject).toMatch(/ready to collect/i);
    expect(message.text).toContain('Sparkle Wash, 12 Allen Avenue, Ikeja');
    expect(message.text).not.toMatch(/out for delivery/i);
  });

  it('says the shop has received the items', async () => {
    await notifyOrderStatusChange(ORDER.id, 'IN_CLEANING');

    expect(emailLib.sendEmail.mock.calls[0][0].subject).toMatch(/received/i);
  });

  it('thanks the customer once they have collected', async () => {
    await notifyOrderStatusChange(ORDER.id, 'COMPLETED');

    expect(emailLib.sendEmail.mock.calls[0][0].text).toMatch(/collected/i);
  });

  it('keeps the rider wording for a home-pickup order', async () => {
    db.order.findUnique.mockResolvedValue({ ...ORDER, pickupOption: 'HOME_PICKUP' });

    await notifyOrderStatusChange(ORDER.id, 'OUT_FOR_DELIVERY');

    expect(emailLib.sendEmail.mock.calls[0][0].subject).toMatch(/out for delivery/i);
  });

  it('falls back to the standard wording for a status a drop-off does not redefine', () => {
    expect(getDropoffStatusCopy('RIDER_ASSIGNED', SHOP)).toBeUndefined();
  });
});

describe('sendDropoffInstructions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    emailLib.sendEmail.mockResolvedValue({ delivered: true });
    process.env.NEXT_PUBLIC_SITE_URL = 'https://example.test';
  });

  const withShop = (patch: Record<string, unknown> = {}) => ({
    id: 'order-abcdef123456',
    customer: { user: { email: 'ada@example.com', fullName: 'Ada Obi' } },
    partner: {
      businessName: 'Sparkle Wash',
      address: '12 Allen Avenue, Ikeja',
      openingTime: '08:00',
      closingTime: '18:00',
      user: { phone: '08012345678' },
      ...patch,
    },
  });

  it('gives the customer the shop, its address, phone and hours', async () => {
    db.order.findUnique.mockResolvedValue(withShop());

    expect(await sendDropoffInstructions('order-abcdef123456')).toBe(true);

    const message = emailLib.sendEmail.mock.calls[0][0];
    expect(message.to).toBe('ada@example.com');
    expect(message.text).toContain('Sparkle Wash');
    expect(message.text).toContain('12 Allen Avenue, Ikeja');
    expect(message.text).toContain('08012345678');
    expect(message.text).toContain('Open 08:00 to 18:00');
  });

  it('leaves out hours and phone the shop never gave rather than printing blanks', async () => {
    db.order.findUnique.mockResolvedValue(
      withShop({ openingTime: null, closingTime: null, user: { phone: null } })
    );

    await sendDropoffInstructions('order-abcdef123456');

    const text = emailLib.sendEmail.mock.calls[0][0].text;
    expect(text).not.toMatch(/Open /);
    expect(text).not.toMatch(/Phone:/);
  });

  it('sends nothing when there is no shop on the order', async () => {
    db.order.findUnique.mockResolvedValue({ ...withShop(), partner: null });

    expect(await sendDropoffInstructions('order-abcdef123456')).toBe(false);
    expect(emailLib.sendEmail).not.toHaveBeenCalled();
  });
});

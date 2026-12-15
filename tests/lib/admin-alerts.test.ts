import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  auditLog: { findFirst: vi.fn(), create: vi.fn() },
  user: { findMany: vi.fn() },
}));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn(), isEmailConfigured: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/email', () => mail);
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { raiseAdminAttention } from '@/lib/admin-alerts';

describe('raiseAdminAttention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ADMIN_ALERT_EMAIL;
    delete process.env.LEAD_ALERT_EMAIL;
    db.auditLog.findFirst.mockResolvedValue(null);
    db.user.findMany.mockResolvedValue([{ email: 'admin@example.com' }]);
    mail.isEmailConfigured.mockReturnValue(true);
    mail.sendEmail.mockResolvedValue({ delivered: true, provider: 'brevo' });
  });

  it('emails every admin account when no address is configured', async () => {
    db.user.findMany.mockResolvedValue([{ email: 'a@example.com' }, { email: 'b@example.com' }]);

    const raised = await raiseAdminAttention('order-1', 'NO_RIDER_FOR_RETURN');

    expect(raised).toBe(true);
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { role: 'ADMIN' } })
    );
    expect(mail.sendEmail.mock.calls.map(([m]) => m.to)).toEqual([
      'a@example.com',
      'b@example.com',
    ]);
    expect(mail.sendEmail.mock.calls[0][0].subject).toContain('needs a rider for delivery');
  });

  it('uses the configured address instead of looking up admins', async () => {
    process.env.ADMIN_ALERT_EMAIL = 'ops@example.com, boss@example.com';

    await raiseAdminAttention('order-1', 'NO_PARTNER_AVAILABLE');

    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(mail.sendEmail.mock.calls.map(([m]) => m.to)).toEqual([
      'ops@example.com',
      'boss@example.com',
    ]);
    expect(mail.sendEmail.mock.calls[0][0].subject).toContain('needs a laundry shop');
  });

  it('says a drop-off customer is waiting to be told where to go', async () => {
    process.env.ADMIN_ALERT_EMAIL = 'ops@example.com';

    await raiseAdminAttention('order-1', 'NO_PARTNER_FOR_DROPOFF');

    const message = mail.sendEmail.mock.calls[0][0];
    expect(message.subject).toContain('needs a shop for drop-off');
    expect(message.text).toMatch(/cannot be told where to go/);
  });

  it('sends one alert per order and reason, however often the sweep retries', async () => {
    db.auditLog.findFirst.mockResolvedValue({ id: 'earlier' });

    const raised = await raiseAdminAttention('order-1', 'NO_RIDER_FOR_RETURN');

    expect(raised).toBe(false);
    expect(mail.sendEmail).not.toHaveBeenCalled();
    expect(db.auditLog.findFirst.mock.calls[0][0].where).toMatchObject({
      entityId: 'order-1',
      changes: { contains: '"reason":"NO_RIDER_FOR_RETURN"' },
    });
  });

  it('records the alert only once an email was actually delivered', async () => {
    mail.sendEmail.mockResolvedValue({ delivered: false, provider: 'brevo', reason: 'down' });

    const raised = await raiseAdminAttention('order-1', 'NO_RIDER_FOR_RETURN');

    // Not recorded, so the next sweep tries again instead of going silent.
    expect(raised).toBe(false);
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('writes the alert to the audit log after delivery', async () => {
    await raiseAdminAttention('order-1', 'NO_PARTNER_AVAILABLE');

    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'ADMIN_ATTENTION_ALERT',
        entityId: 'order-1',
        changes: expect.stringContaining('"reason":"NO_PARTNER_AVAILABLE"'),
      }),
    });
  });

  it('does nothing, and does not throw, when email is not configured', async () => {
    mail.isEmailConfigured.mockReturnValue(false);

    await expect(raiseAdminAttention('order-1', 'NO_RIDER_FOR_RETURN')).resolves.toBe(false);
    expect(mail.sendEmail).not.toHaveBeenCalled();
  });

  it('never throws into the order action that triggered it', async () => {
    db.auditLog.findFirst.mockRejectedValue(new Error('db down'));

    await expect(raiseAdminAttention('order-1', 'NO_RIDER_FOR_RETURN')).resolves.toBe(false);
  });
});

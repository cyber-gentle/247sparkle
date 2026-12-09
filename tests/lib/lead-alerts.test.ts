import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  quotation: { create: vi.fn() },
  auditLog: { create: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ default: db }));

const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger }));

const email = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  isEmailConfigured: vi.fn(),
}));
vi.mock('@/lib/email', () => ({
  sendEmail: email.sendEmail,
  isEmailConfigured: email.isEmailConfigured,
}));

import { sendLeadAlert } from '@/lib/lead-alerts';
import { POST as contactPost } from '@/app/api/contact/route';

const LEAD = {
  kind: 'contact' as const,
  name: 'Ada Obi',
  email: 'ada@example.com',
  phone: '08012345678',
  message: 'Please quote me for a deep clean.',
  reference: 'q-1',
};

describe('lead alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LEAD_ALERT_EMAIL = 'team@247sparkle.com';
    email.isEmailConfigured.mockReturnValue(true);
    email.sendEmail.mockResolvedValue({ delivered: true, provider: 'brevo' });
  });

  afterEach(() => {
    delete process.env.LEAD_ALERT_EMAIL;
  });

  it('emails the team with the lead details', async () => {
    const sent = await sendLeadAlert(LEAD);

    expect(sent).toBe(true);
    const message = email.sendEmail.mock.calls[0][0];
    expect(message.to).toBe('team@247sparkle.com');
    expect(message.subject).toContain('Ada Obi');
    expect(message.text).toContain('08012345678');
    expect(message.text).toContain('Please quote me for a deep clean.');
  });

  it('says plainly when there is nowhere to send it, rather than failing silently', async () => {
    delete process.env.LEAD_ALERT_EMAIL;

    expect(await sendLeadAlert(LEAD)).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('lead_alert_skipped', {
      kind: 'contact',
      reference: 'q-1',
      reason: 'NO_LEAD_ALERT_EMAIL',
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it('logs a provider refusal as an error, not a warning', async () => {
    email.sendEmail.mockResolvedValue({ delivered: false, provider: 'brevo', reason: 'HTTP_400' });

    expect(await sendLeadAlert(LEAD)).toBe(false);
    expect(logger.error).toHaveBeenCalledWith('lead_alert_not_delivered', {
      kind: 'contact',
      reference: 'q-1',
      reason: 'HTTP_400',
    });
  });

  it('never throws, so a customer request cannot fail because of an alert', async () => {
    email.sendEmail.mockRejectedValue(new Error('network down'));

    await expect(sendLeadAlert(LEAD)).resolves.toBe(false);
    expect(logger.error).toHaveBeenCalledWith('lead_alert_failed', expect.anything());
  });

  it('does not attempt a send when no provider is configured', async () => {
    email.isEmailConfigured.mockReturnValue(false);

    expect(await sendLeadAlert(LEAD)).toBe(false);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('a broken alert cannot cost us the lead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LEAD_ALERT_EMAIL = 'team@247sparkle.com';
    email.isEmailConfigured.mockReturnValue(true);
    email.sendEmail.mockRejectedValue(new Error('brevo is down'));
    db.quotation.create.mockResolvedValue({ id: 'q-9' });
    db.auditLog.create.mockResolvedValue({});
  });

  it('still returns 201 and saves the lead when the email throws', async () => {
    const request = new Request('http://localhost/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Ada Obi',
        email: 'ada@example.com',
        phone: '08012345678',
        message: 'Please quote me for a deep clean of a 3-bedroom flat.',
      }),
    });

    const response = await contactPost(request as never);

    expect(response.status).toBe(201);
    expect(db.quotation.create).toHaveBeenCalled();
    // The alert failed, and it is on the record as failed — not swallowed.
    expect(logger.error).toHaveBeenCalledWith('lead_alert_failed', expect.anything());
  });
});

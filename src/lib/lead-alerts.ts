import { logger } from '@/lib/logger';
import { sendEmail, isEmailConfigured } from '@/lib/email';

/** Where new leads are announced. Set LEAD_ALERT_EMAIL on the service. */
function alertRecipient(): string | null {
  const configured = process.env.LEAD_ALERT_EMAIL?.trim();
  return configured ? configured : null;
}

export type LeadKind = 'contact' | 'quotation';

export type LeadAlert = {
  kind: LeadKind;
  name: string;
  businessName?: string | null;
  email: string;
  phone: string;
  service?: string | null;
  address?: string | null;
  message: string;
  reference: string;
};

/**
 * Announce a new lead to the team.
 *
 * The lead is already saved before this runs: a failed alert must never lose
 * a customer's enquiry, and must never fail the request the customer made.
 * What it must do is leave a record, because a lead nobody was told about is
 * a lead that goes cold — that is the failure this is here to prevent.
 *
 * Returns whether the alert was delivered, for the caller's own logging. The
 * caller does not act on it beyond that.
 */
export async function sendLeadAlert(lead: LeadAlert): Promise<boolean> {
  const to = alertRecipient();

  if (!to) {
    // No recipient configured is a setup gap, not a delivery failure: the
    // lead is still in the database and visible in the admin quotations list.
    logger.warn('lead_alert_skipped', {
      kind: lead.kind,
      reference: lead.reference,
      reason: 'NO_LEAD_ALERT_EMAIL',
    });
    return false;
  }

  if (!isEmailConfigured()) {
    logger.warn('lead_alert_skipped', {
      kind: lead.kind,
      reference: lead.reference,
      reason: 'EMAIL_NOT_CONFIGURED',
    });
    return false;
  }

  const what = lead.kind === 'contact' ? 'contact message' : 'quotation request';
  const rows: Array<[string, string | null | undefined]> = [
    ['Name', lead.name],
    ['Business', lead.businessName],
    ['Service', lead.service],
    ['Address', lead.address],
    ['Email', lead.email],
    ['Phone', lead.phone],
    ['Reference', lead.reference],
  ];

  try {
    const result = await sendEmail({
      to,
      subject: `New ${what}: ${lead.name}${lead.businessName ? ` (${lead.businessName})` : ''}`,
      text: [
        `A new ${what} came in.`,
        '',
        ...rows.filter(([, v]) => v).map(([label, value]) => `${label}: ${value}`),
        '',
        lead.message,
        '',
        'Open the admin quotations list to respond.',
      ].join('\n'),
      html: `
        <p>A new ${what} came in.</p>
        <p>
          ${rows
            .filter(([, v]) => v)
            .map(([label, value]) => `<strong>${label}:</strong> ${value}`)
            .join('<br />')}
        </p>
        <p style="white-space: pre-wrap">${lead.message}</p>
        <p>Open the admin quotations list to respond.</p>
      `,
    });

    if (!result.delivered) {
      logger.error('lead_alert_not_delivered', {
        kind: lead.kind,
        reference: lead.reference,
        reason: result.reason,
      });
      return false;
    }

    logger.info('lead_alert_sent', { kind: lead.kind, reference: lead.reference });
    return true;
  } catch (error) {
    // Never let an alert failure reach the customer's request.
    logger.error('lead_alert_failed', { kind: lead.kind, reference: lead.reference, error });
    return false;
  }
}

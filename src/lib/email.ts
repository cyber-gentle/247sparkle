import { logger } from '@/lib/logger';

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type EmailProvider = 'resend' | 'none';

export type EmailResult = {
  delivered: boolean;
  provider: EmailProvider;
  reason?: string;
};

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = '247Sparkle <no-reply@247sparkle.com>';

export function getEmailFromAddress(): string {
  return process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;
}

/**
 * Email is optional infrastructure: the platform must stay fully functional
 * (order flow, payments, dashboards) even when no provider is wired up yet.
 * Configure `RESEND_API_KEY` to enable real delivery at launch.
 */
export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/**
 * Until the sending domain is verified in Resend, a key is not enough: the
 * provider accepts mail only for the address that owns the account. Everything
 * else is refused at send time, which is why this has to be visible.
 *
 * `EMAIL_SANDBOX` is set to 'true' while that is the case.
 */
export function isEmailSandboxed(): boolean {
  return process.env.EMAIL_SANDBOX?.trim().toLowerCase() === 'true';
}

/**
 * What a health check needs to know about outbound email, without sending
 * anything or leaking the key.
 */
export function emailHealth(): {
  status: 'ok' | 'sandbox' | 'unconfigured';
  provider: EmailProvider;
} {
  if (!isEmailConfigured()) return { status: 'unconfigured', provider: 'none' };
  // 'sandbox' = configured, but only the account owner can receive mail.
  if (isEmailSandboxed()) return { status: 'sandbox', provider: 'resend' };
  return { status: 'ok', provider: 'resend' };
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  if (!isEmailConfigured()) {
    // Never log the recipient address; keep operational logs PII-free.
    logger.warn('email_not_configured', { subject: message.subject });
    return { delivered: false, provider: 'none', reason: 'EMAIL_NOT_CONFIGURED' };
  }

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: getEmailFromAddress(),
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      if (isEmailSandboxed()) {
        // The expected failure while the domain is unverified: Resend refuses
        // any recipient except the account owner. Log it once, plainly, rather
        // than as an unexplained provider error.
        logger.warn('email_refused_sandbox', {
          subject: message.subject,
          detail: detail.slice(0, 200),
        });
        return { delivered: false, provider: 'resend', reason: 'EMAIL_SANDBOXED' };
      }
      // A configured provider that refuses a message is a real fault: a
      // customer is being told something was sent when it was not.
      logger.error('email_send_failed', {
        status: response.status,
        detail: detail.slice(0, 300),
      });
      return { delivered: false, provider: 'resend', reason: `HTTP_${response.status}` };
    }

    return { delivered: true, provider: 'resend' };
  } catch (error) {
    logger.error('email_send_error', { error });
    return { delivered: false, provider: 'resend', reason: 'NETWORK_ERROR' };
  }
}

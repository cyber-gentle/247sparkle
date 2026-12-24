import { logger } from '@/lib/logger';

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type EmailProvider = 'brevo' | 'resend' | 'none';

export type EmailResult = {
  delivered: boolean;
  provider: EmailProvider;
  reason?: string;
};

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
/** A stuck email must not hold up the order or payout it is about. */
const EMAIL_TIMEOUT_MS = 15_000;

const DEFAULT_FROM = '247Sparkle <no-reply@247sparkle.com>';

export function getEmailFromAddress(): string {
  return process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;
}

/**
 * `247Sparkle <no-reply@example.com>` → { name: '247Sparkle', email: '...' }.
 * Brevo takes the parts separately; Resend takes the raw string.
 */
export function parseFromAddress(raw: string): { name: string; email: string } {
  const match = raw.match(/^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/);
  if (!match) return { name: '247Sparkle', email: raw.trim() };
  const name = match[1].replace(/^"|"$/g, '').trim() || '247Sparkle';
  return { name, email: match[2].trim() };
}

function hasBrevo(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim());
}

function hasResend(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/**
 * Which provider environment variables the running process can actually see.
 *
 * When a send fails, the first question is always "did the key reach the app
 * at all?" — a missing Brevo key silently falls back to Resend, which looks
 * identical from the outside. This reports presence only (booleans), never
 * any part of a key's value, so it is safe to expose on the readiness
 * endpoint of a public service.
 */
export function emailProviderConfig(): {
  brevoKeyPresent: boolean;
  resendKeyPresent: boolean;
  sandbox: boolean;
} {
  return {
    brevoKeyPresent: hasBrevo(),
    resendKeyPresent: hasResend(),
    sandbox: isEmailSandboxed(),
  };
}

/**
 * Email is optional infrastructure: the platform must stay fully functional
 * (order flow, payments, dashboards) even when no provider is wired up yet.
 *
 * Brevo is preferred when configured. It verifies a single sender address
 * rather than a whole domain, so it can reach real customers before a domain
 * exists — which Resend cannot. Resend stays as a fallback.
 */
export function isEmailConfigured(): boolean {
  return hasBrevo() || hasResend();
}

/**
 * Until the sending domain is verified, some providers only accept the address
 * that owns the account. Everything else is refused at send time, so the state
 * has to be visible. Set `EMAIL_SANDBOX=true` while that is the case.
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
  /** Presence (never the value) of each provider key the process can see. */
  config: ReturnType<typeof emailProviderConfig>;
} {
  const provider: EmailProvider = hasBrevo() ? 'brevo' : hasResend() ? 'resend' : 'none';
  const config = emailProviderConfig();
  if (provider === 'none') return { status: 'unconfigured', provider, config };
  // 'sandbox' = configured, but only the account owner can receive mail.
  if (isEmailSandboxed()) return { status: 'sandbox', provider, config };
  return { status: 'ok', provider, config };
}

/**
 * The names of environment variables that mention Brevo, so a misnamed or
 * whitespace-padded variable can be told apart from a missing one.
 *
 * Names only, JSON-quoted so a trailing space is visible. Values are never
 * included — this is safe to expose on a public readiness endpoint.
 */
export function brevoEnvNames(): { names: string[]; exact: boolean } {
  const names = Object.keys(process.env).filter((key) => /brevo/i.test(key));
  return {
    names: names.map((name) => JSON.stringify(name)).sort(),
    exact: names.includes('BREVO_API_KEY'),
  };
}

async function sendViaBrevo(message: EmailMessage): Promise<EmailResult> {
  const sender = parseFromAddress(getEmailFromAddress());

  // Render blocks outbound SMTP, so this must be the HTTPS API, not port 587.
  const response = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
    headers: {
      'api-key': process.env.BREVO_API_KEY!.trim(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: [{ email: message.to }],
      subject: message.subject,
      htmlContent: message.html,
      textContent: message.text,
      // Password resets and order updates are transactional; keeping them in
      // their own stream protects deliverability.
      headers: { 'X-Mailin-custom': 'transactional' },
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    logger.error('email_send_failed', {
      provider: 'brevo',
      status: response.status,
      detail: detail.slice(0, 300),
    });
    return { delivered: false, provider: 'brevo', reason: `HTTP_${response.status}` };
  }

  return { delivered: true, provider: 'brevo' };
}

async function sendViaResend(message: EmailMessage): Promise<EmailResult> {
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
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
      provider: 'resend',
      status: response.status,
      detail: detail.slice(0, 300),
    });
    return { delivered: false, provider: 'resend', reason: `HTTP_${response.status}` };
  }

  return { delivered: true, provider: 'resend' };
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const provider: EmailProvider = hasBrevo() ? 'brevo' : hasResend() ? 'resend' : 'none';

  if (provider === 'none') {
    // Never log the recipient address; keep operational logs PII-free.
    logger.warn('email_not_configured', { subject: message.subject });
    return { delivered: false, provider: 'none', reason: 'EMAIL_NOT_CONFIGURED' };
  }

  try {
    return provider === 'brevo' ? await sendViaBrevo(message) : await sendViaResend(message);
  } catch (error) {
    logger.error('email_send_error', { provider, error });
    return { delivered: false, provider, reason: 'NETWORK_ERROR' };
  }
}

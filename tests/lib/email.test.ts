import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  brevoEnvNames,
  emailHealth,
  parseFromAddress,
  sendEmail,
  type EmailMessage,
} from '@/lib/email';

const message: EmailMessage = {
  to: 'customer@example.com',
  subject: 'Your 247Sparkle order',
  text: 'Your order is on the way.',
  html: '<p>Your order is on the way.</p>',
};

const ENV_KEYS = ['BREVO_API_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_SANDBOX'] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('parseFromAddress', () => {
  it('splits "Name <address>" into Brevo sender parts', () => {
    expect(parseFromAddress('247Sparkle <no-reply@example.com>')).toEqual({
      name: '247Sparkle',
      email: 'no-reply@example.com',
    });
  });

  it('tolerates a bare address and stray quotes', () => {
    expect(parseFromAddress('no-reply@example.com')).toEqual({
      name: '247Sparkle',
      email: 'no-reply@example.com',
    });
    expect(parseFromAddress('"Laundry Co" <a@b.co>')).toEqual({
      name: 'Laundry Co',
      email: 'a@b.co',
    });
  });
});

describe('provider selection', () => {
  it('prefers Brevo when both keys are present', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    process.env.RESEND_API_KEY = 're-test';
    process.env.EMAIL_FROM = '247Sparkle <verified@gmail.com>';

    expect(emailHealth()).toEqual({
      status: 'ok',
      provider: 'brevo',
      config: { brevoKeyPresent: true, resendKeyPresent: true, sandbox: false },
    });

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmail(message);

    expect(result).toEqual({ delivered: true, provider: 'brevo' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.brevo.com/v3/smtp/email');
    vi.unstubAllGlobals();
  });

  it('falls back to Resend when only that key exists', async () => {
    process.env.RESEND_API_KEY = 're-test';

    expect(emailHealth()).toEqual({
      status: 'ok',
      provider: 'resend',
      config: { brevoKeyPresent: false, resendKeyPresent: true, sandbox: false },
    });

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmail(message);

    expect(result).toEqual({ delivered: true, provider: 'resend' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
    vi.unstubAllGlobals();
  });

  it('reports unconfigured when no key is set and never calls the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(emailHealth()).toEqual({
      status: 'unconfigured',
      provider: 'none',
      config: { brevoKeyPresent: false, resendKeyPresent: false, sandbox: false },
    });
    expect(await sendEmail(message)).toEqual({
      delivered: false,
      provider: 'none',
      reason: 'EMAIL_NOT_CONFIGURED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('Brevo request shape', () => {
  beforeEach(() => {
    process.env.BREVO_API_KEY = 'xkeysib-test';
    process.env.EMAIL_FROM = '247Sparkle <verified@gmail.com>';
  });

  it('sends the API key in the api-key header and the split sender', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await sendEmail(message);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers['api-key']).toBe('xkeysib-test');

    const body = JSON.parse(init.body);
    expect(body.sender).toEqual({ name: '247Sparkle', email: 'verified@gmail.com' });
    expect(body.to).toEqual([{ email: 'customer@example.com' }]);
    expect(body.subject).toBe('Your 247Sparkle order');
    expect(body.htmlContent).toContain('on the way');
    expect(body.textContent).toContain('on the way');
    vi.unstubAllGlobals();
  });

  it('never uses SMTP — Render blocks those ports', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await sendEmail(message);

    // The only transport is an HTTPS call to api.brevo.com.
    expect(fetchMock.mock.calls[0][0]).toMatch(/^https:\/\/api\.brevo\.com\//);
    vi.unstubAllGlobals();
  });

  it('reports a refusal as undelivered instead of swallowing it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: 'unrecognised IP address' }), { status: 401 })
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmail(message);

    expect(result).toEqual({ delivered: false, provider: 'brevo', reason: 'HTTP_401' });
    vi.unstubAllGlobals();
  });

  it('reports a network failure as undelivered', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')));

    const result = await sendEmail(message);

    expect(result).toEqual({ delivered: false, provider: 'brevo', reason: 'NETWORK_ERROR' });
    vi.unstubAllGlobals();
  });
});

describe('provider key reporting', () => {
  it('reports which keys reached the process without leaking their values', () => {
    process.env.BREVO_API_KEY = 'xkeysib-super-secret-value';
    process.env.RESEND_API_KEY = 're-another-secret-value';
    process.env.EMAIL_FROM = '247Sparkle <verified@gmail.com>';

    const health = emailHealth();

    expect(health.config).toEqual({
      brevoKeyPresent: true,
      resendKeyPresent: true,
      sandbox: false,
    });
    const serialized = JSON.stringify(health);
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('another-secret');
  });

  it('catches the case that looks identical from outside: Brevo key missing', () => {
    process.env.BREVO_API_KEY = '   ';
    process.env.RESEND_API_KEY = 're-test';

    const health = emailHealth();

    // Whitespace-only is not a key. This is the silent fallback to Resend.
    expect(health.provider).toBe('resend');
    expect(health.config.brevoKeyPresent).toBe(false);
  });
});

describe('brevoEnvNames', () => {
  it('reports variable names, quoted, and never their values', () => {
    process.env.BREVO_API_KEY = 'xkeysib-do-not-leak-this';
    process.env.BREVO_WEBHOOK_SECRET = 'also-do-not-leak';

    const result = brevoEnvNames();

    expect(result.exact).toBe(true);
    expect(result.names).toContain('"BREVO_API_KEY"');
    expect(JSON.stringify(result)).not.toContain('do-not-leak');

    delete process.env.BREVO_WEBHOOK_SECRET;
  });

  it('makes a whitespace-padded name visible instead of silently missing', () => {
    delete process.env.BREVO_API_KEY;
    process.env['BREVO_API_KEY '] = 'xkeysib-test';

    const result = brevoEnvNames();

    expect(result.exact).toBe(false);
    expect(result.names).toContain('"BREVO_API_KEY "');

    delete process.env['BREVO_API_KEY '];
  });
});

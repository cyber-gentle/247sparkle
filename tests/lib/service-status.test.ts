import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const axios = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), create: vi.fn() }));
vi.mock('axios', () => ({ default: { create: axios.create.mockReturnValue(axios) } }));

import { serviceStatuses } from '@/lib/service-status';

const byId = async (ask: boolean) =>
  Object.fromEntries((await serviceStatuses({ ask })).map((s) => [s.id, s]));

function live() {
  vi.stubEnv('DOJAH_APP_ID', 'app-id-value');
  vi.stubEnv('DOJAH_SECRET_KEY', 'dojah-secret-value');
  vi.stubEnv('DOJAH_ENV', 'live');
  vi.stubEnv('PAYSTACK_SECRET_KEY', 'sk_live_value');
  vi.stubEnv('BREVO_API_KEY', 'brevo-secret-value');
  vi.stubEnv('LEAD_ALERT_EMAIL', 'owner@example.test');
  vi.stubEnv('CRON_SECRET', 'cron-secret-value');
}

describe('service status', () => {
  beforeEach(() => {
    vi.stubEnv('DOJAH_BASE_URL', '');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('EMAIL_SANDBOX', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    axios.get.mockReset();
  });

  const dojahSays = (body: unknown, status = 200) =>
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))
    );

  it('reports live services with their balances, and no part of any key', async () => {
    live();
    dojahSays({ entity: { wallet_balance: '14132.00' } });
    axios.get.mockResolvedValue({ data: { data: [{ currency: 'NGN', balance: 2_500_000 }] } });

    const services = await byId(true);

    expect(Object.values(services).every((s) => s.state === 'ok')).toBe(true);
    expect(services.dojah.detail).toContain('₦14,132');
    expect(services.paystack.detail).toContain('₦25,000');
    expect(JSON.stringify(services)).not.toMatch(/secret-value|sk_live|app-id-value/);
  });

  it('warns about test mode without calling anyone', async () => {
    live();
    vi.stubEnv('DOJAH_ENV', '');
    vi.stubEnv('PAYSTACK_SECRET_KEY', 'sk_test_value');
    dojahSays({});

    const services = await byId(true);

    expect(services.dojah.state).toBe('warning');
    expect(services.paystack.state).toBe('warning');
    expect(fetch).not.toHaveBeenCalled();
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('reports refused keys, and credit that is running out', async () => {
    live();
    dojahSays({ entity: { wallet_balance: '150' } });
    axios.get.mockRejectedValue(new Error('Invalid key'));
    let services = await byId(true);
    expect(services.dojah.state).toBe('warning');
    expect(services.paystack.state).toBe('problem');

    dojahSays({}, 401);
    services = await byId(true);
    expect(services.dojah.state).toBe('problem');
  });

  it('reports what is not set up', async () => {
    for (const key of [
      'DOJAH_APP_ID',
      'DOJAH_SECRET_KEY',
      'PAYSTACK_SECRET_KEY',
      'BREVO_API_KEY',
      'LEAD_ALERT_EMAIL',
      'CRON_SECRET',
    ]) {
      vi.stubEnv(key, '');
    }
    const services = await byId(false);
    expect(Object.values(services).every((s) => s.state !== 'ok')).toBe(true);
  });
});

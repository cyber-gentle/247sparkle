import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger }));

import {
  dojahEnvironment,
  isDojahConfigured,
  namesAlign,
  verifyCompany,
  verifyPerson,
} from '@/lib/dojah';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('dojah configuration', () => {
  afterEach(() => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
    delete process.env.DOJAH_ENV;
    delete process.env.DOJAH_BASE_URL;
  });

  it('is unconfigured until both keys exist', () => {
    expect(isDojahConfigured()).toBe(false);
    process.env.DOJAH_APP_ID = 'app';
    expect(isDojahConfigured()).toBe(false);
    process.env.DOJAH_SECRET_KEY = 'secret';
    expect(isDojahConfigured()).toBe(true);
  });

  it('defaults to sandbox, so a missing env var cannot spend money', () => {
    process.env.DOJAH_APP_ID = 'app';
    process.env.DOJAH_SECRET_KEY = 'secret';
    expect(dojahEnvironment()).toBe('sandbox');
  });

  it('reports live only when explicitly asked', () => {
    process.env.DOJAH_APP_ID = 'app';
    process.env.DOJAH_SECRET_KEY = 'secret';
    process.env.DOJAH_ENV = 'live';
    expect(dojahEnvironment()).toBe('live');
  });

  it('trims whitespace off keys, which is how an empty-looking key hides', () => {
    process.env.DOJAH_APP_ID = '   ';
    process.env.DOJAH_SECRET_KEY = 'secret';
    expect(isDojahConfigured()).toBe(false);
  });
});

describe('name matching', () => {
  it('accepts the same name with different casing and punctuation', () => {
    expect(namesAlign('john doe', 'JOHN DOE')).toBe(true);
    expect(namesAlign('John  Doe', 'JOHN   DOE')).toBe(true);
    expect(namesAlign('O’Brien Cleaning', 'OBRIEN CLEANING')).toBe(true);
  });

  it('accepts an official record that carries extra middle names', () => {
    // The partner gave two names; NIMC has three. Blocks nobody honest.
    expect(namesAlign('Musa John', 'JOHN MUSA DOE')).toBe(true);
  });

  it('accepts words in a different order', () => {
    expect(namesAlign('Doe John', 'JOHN DOE')).toBe(true);
  });

  it('ignores company suffixes that people omit', () => {
    expect(namesAlign('Sparkle Cleaning', 'SPARKLE CLEANING LIMITED')).toBe(true);
    expect(namesAlign('Sparkle Cleaning Ltd', 'SPARKLE CLEANING')).toBe(true);
  });

  it('rejects a missing name, which is the case worth blocking', () => {
    expect(namesAlign('John Doe', 'JOHN SMITH')).toBe(false);
    expect(namesAlign('Ade Bright Cleaners', 'ADE BRIGHT LAUNDRY')).toBe(false);
  });

  it('rejects a swapped-in surname even when one word matches', () => {
    expect(namesAlign('John Musa', 'JOHN OKAFOR')).toBe(false);
  });

  it('will not let one official word cover two submitted words', () => {
    // Otherwise "KEMI KEMI" would match a single "KEMI".
    expect(namesAlign('Kemi Kemi', 'KEMI')).toBe(false);
  });

  it('tolerates a one-letter slip in a long word only', () => {
    expect(namesAlign('ABDULAHI Cleaning', 'ABDULLAHI CLEANING')).toBe(true);
    // Short words must match exactly: KEN is not BEN.
    expect(namesAlign('Ken Doe', 'BEN DOE')).toBe(false);
  });

  it('rejects when there is no official record at all', () => {
    expect(namesAlign('John Doe', undefined)).toBe(false);
    expect(namesAlign('John Doe', '')).toBe(false);
  });
});

describe('CAC business verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DOJAH_APP_ID = 'app-id';
    process.env.DOJAH_SECRET_KEY = 'secret-key';
    delete process.env.DOJAH_ENV;
    delete process.env.DOJAH_BASE_URL;
  });

  afterEach(() => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  it('sends the AppId header in PascalCase, which the docs require', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        entity: { company_name: 'SPARKLE CLEANING', status: 'Active', rc_number: '1261103' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await verifyCompany({ rcNumber: '1261103', claimedName: 'Sparkle Cleaning' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/v1/kyc/cac/basic');
    expect(String(url)).toContain('rc_number=1261103');
    expect(init.headers.AppId).toBe('app-id');
    // Raw key, not a Bearer token — a plain mistake that returns 401.
    expect(init.headers.Authorization).toBe('secret-key');
  });

  it('verifies when the record is found, active, and the name lines up', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { company_name: 'SPARKLE CLEANING LTD', status: 'Active' } })
        )
    );

    const result = await verifyCompany({ rcNumber: '1261103', claimedName: 'Sparkle Cleaning' });

    expect(result.verified).toBe(true);
    expect(result.companyName).toBe('SPARKLE CLEANING LTD');
  });

  it('refuses a company the registry lists as not active', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { company_name: 'SPARKLE CLEANING', status: 'Not Active' } })
        )
    );

    const result = await verifyCompany({ rcNumber: '1261103', claimedName: 'Sparkle Cleaning' });

    expect(result.verified).toBe(false);
    expect(result.reason).toContain('NOT_ACTIVE');
  });

  it('refuses when the registered name is someone else’s business', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ entity: { company_name: 'ANOTHER COMPANY', status: 'Active' } })
        )
    );

    const result = await verifyCompany({ rcNumber: '1261103', claimedName: 'Sparkle Cleaning' });

    expect(result.verified).toBe(false);
    expect(result.reason).toContain('NAME_MISMATCH');
    expect(result.reason).toContain('ANOTHER COMPANY');
  });

  it('treats a 404 as "no record", not as an outage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));

    const result = await verifyCompany({ rcNumber: '9999999', claimedName: 'X' });

    expect(result.verified).toBe(false);
    expect(result.reason).toBe('NOT_FOUND');
  });

  it('treats an empty wallet separately, because that is a top-up not a rejection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 402 })));

    const result = await verifyCompany({ rcNumber: '1261103', claimedName: 'Sparkle' });

    expect(result.reason).toBe('WALLET_EMPTY');
  });

  it('never verifies when Dojah is not configured', async () => {
    delete process.env.DOJAH_APP_ID;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyCompany({ rcNumber: '1261103', claimedName: 'Sparkle' });

    expect(result.verified).toBe(false);
    expect(result.reason).toBe('DOJAH_NOT_CONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('NIN person verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DOJAH_APP_ID = 'app-id';
    process.env.DOJAH_SECRET_KEY = 'secret-key';
  });

  afterEach(() => {
    delete process.env.DOJAH_APP_ID;
    delete process.env.DOJAH_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  it('verifies a person whose name matches the NIMC record', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          entity: { first_name: 'MUSA', middle_name: 'DOE', last_name: 'JOHN' },
        })
      )
    );

    const result = await verifyPerson({ nin: '70123456789', claimedName: 'Musa John' });

    expect(result.verified).toBe(true);
    expect(result.fullName).toBe('MUSA DOE JOHN');
  });

  it('refuses a NIN that is not 11 digits, without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyPerson({ nin: '12345', claimedName: 'Musa John' });

    expect(result.verified).toBe(false);
    expect(result.reason).toBe('INVALID_NIN');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a NIN belonging to somebody else', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ entity: { first_name: 'ADA', last_name: 'OBI' } }))
    );

    const result = await verifyPerson({ nin: '70123456789', claimedName: 'Musa John' });

    expect(result.verified).toBe(false);
    expect(result.reason).toContain('NAME_MISMATCH');
  });

  it('does not put the NIN in the log line', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ entity: { first_name: 'MUSA', last_name: 'JOHN' } }))
    );

    await verifyPerson({ nin: '70123456789', claimedName: 'Musa John' });

    const logged = JSON.stringify(logger.info.mock.calls) + JSON.stringify(logger.warn.mock.calls);
    expect(logged).not.toContain('70123456789');
  });
});

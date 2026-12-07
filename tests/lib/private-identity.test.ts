import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  identityPathFromReceipt,
  readPrivateIdentity,
  uploadPrivateIdentity,
} from '@/lib/private-identity';

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
  vi.stubEnv('JWT_SECRET', 'test-signing-secret-that-is-long-enough');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('private identity storage', () => {
  it('uploads privately and signs an expiring receipt without exposing a public URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const receipt = await uploadPrivateIdentity(Buffer.from('image'), 'image/jpeg');
    const path = await identityPathFromReceipt(receipt);
    expect(path).toMatch(/^private-identity:[0-9a-f-]{36}$/);
    expect(receipt).not.toContain('supabase.co');
    expect(fetchMock.mock.calls[0][0]).toContain('/storage/v1/object/partner-identity/');
    expect(await identityPathFromReceipt(receipt + 'invalid')).toBeNull();
  });

  it('rejects legacy URLs and malformed paths without contacting storage', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await readPrivateIdentity('https://example.com/photo.jpg')).toBeNull();
    expect(await readPrivateIdentity('private-identity:../x')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

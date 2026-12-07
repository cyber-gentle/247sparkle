import { describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  findUnique: vi.fn(),
  readPrivateIdentity: vi.fn(),
}));
vi.mock('@/lib/api-auth', () => ({ requireRole: mocks.requireRole }));
vi.mock('@/lib/db', () => ({ default: { partner: { findUnique: mocks.findUnique } } }));
vi.mock('@/lib/private-identity', () => ({ readPrivateIdentity: mocks.readPrivateIdentity }));
import { GET } from '@/app/api/admin/partners/[id]/identity/route';

const request = () => new NextRequest('http://localhost/api/admin/partners/partner-1/identity');
const params = { params: Promise.resolve({ id: 'partner-1' }) };

describe('identity document access', () => {
  it('rejects callers without admin authorization before looking up documents', async () => {
    mocks.requireRole.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({}, { status: 403 }),
    });
    const response = await GET(request(), params);
    expect(response.status).toBe(403);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it('returns a private no-store attachment for an authorized admin', async () => {
    mocks.requireRole.mockResolvedValueOnce({ ok: true, session: { role: 'ADMIN' } });
    mocks.findUnique.mockResolvedValueOnce({ ninPhotoUrl: 'private-identity:valid' });
    mocks.readPrivateIdentity.mockResolvedValueOnce(new Response('image', { status: 200 }));
    const response = await GET(request(), params);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-disposition')).toContain('attachment');
  });
});

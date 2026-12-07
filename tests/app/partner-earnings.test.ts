import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
vi.mock('@/lib/api-auth', () => auth);
import { GET } from '@/app/api/partner/earnings/route';

function req() {
  return new NextRequest('http://localhost/api/partner/earnings');
}

describe('partner earnings', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects unauthenticated requests', async () => {
    auth.requireRole.mockResolvedValue({
      ok: false,
      response: Response.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    expect((await GET(req())).status).toBe(401);
  });

  it('reports earnings as unavailable instead of returning estimates', async () => {
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'partner-user', role: 'PARTNER' },
    });
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: false });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

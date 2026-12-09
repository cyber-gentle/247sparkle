import { describe, expect, it } from 'vitest';
import { checkReadiness } from '@/lib/health';

describe('database-backed operations baseline', () => {
  it('reports ready when the guarded local PostgreSQL integration database is reachable', async () => {
    // Email state is reported alongside the database. This suite runs without
    // RESEND_API_KEY, so email is expected to be 'unconfigured' — which is
    // exactly the deploy state the check exists to make visible.
    await expect(checkReadiness()).resolves.toEqual({
      ready: true,
      checks: { database: 'ok', email: 'unconfigured' },
    });
  });
});

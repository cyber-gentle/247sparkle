import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

describe('signup photo upload proxy', () => {
  it('allows an anonymous same-origin upload to reach the handler', async () => {
    const response = await proxy(
      new NextRequest('http://localhost:4028/api/upload', {
        method: 'POST',
        headers: { origin: 'http://localhost:4028' },
      })
    );
    expect(response.status).toBe(200);
  });

  it('blocks cross-origin upload requests', async () => {
    const response = await proxy(
      new NextRequest('http://localhost:4028/api/upload', {
        method: 'POST',
        headers: { origin: 'https://attacker.example' },
      })
    );
    expect(response.status).toBe(403);
  });
});

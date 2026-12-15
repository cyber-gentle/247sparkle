import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPARKLE_LOCATION_EMBED_URL } from '@/components/LocationMap';

// The CSP only lets us frame hosts listed in frame-src. If the map embed URL
// starts on any other host (e.g. maps.google.com) the browser blocks it and
// the contact page shows a broken-page icon instead of the map.
describe('contact map embed vs Content-Security-Policy', () => {
  it('starts on a host allowed by frame-src', () => {
    const config = readFileSync('next.config.mjs', 'utf8');
    const frameSrc = /frame-src ([^;]+);/.exec(config)?.[1] ?? '';
    const allowed = frameSrc.split(/\s+/).filter(Boolean);
    const origin = new URL(SPARKLE_LOCATION_EMBED_URL).origin;
    expect(allowed).toContain(origin);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('customer dashboard responsive shell', () => {
  it('does not nest the dashboard inside a second customer portal shell', () => {
    expect(read('src/app/customer/layout.tsx')).toContain("'/customer/dashboard'");
  });

  it('uses desktop-only sidebar offsets and opens a mobile drawer', () => {
    const page = read('src/app/customer-dashboard/page.tsx');
    expect(page).toContain('lg:ml-16');
    expect(page).toContain('lg:ml-64');
    expect(page).toContain('lg:left-16');
    expect(page).toContain('lg:left-64');
    expect(page).toContain('mobileOpen={mobileMenuOpen}');
    expect(page).toContain('onNavigate={() => setMobileMenuOpen(false)}');
    expect(page).not.toContain('style={{ marginLeft:');
  });
});

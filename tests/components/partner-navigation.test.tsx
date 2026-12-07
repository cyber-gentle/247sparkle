import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PartnerNavigation from '@/app/partner/PartnerNavigation';

describe('partner navigation', () => {
  it('provides home, orders, earnings and profile destinations and identifies the current page', () => {
    const html = renderToStaticMarkup(<PartnerNavigation active="orders" />);
    expect(html).toContain('Home');
    expect(html).toContain('Orders');
    expect(html).toContain('Earnings');
    expect(html).toContain('Profile');
    expect(html).toContain('href="/partner/dashboard#orders"');
    expect(html).toContain('href="/partner/profile"');
    expect(html).toContain('aria-current="page"');
  });
  it('offers a mobile-only version for the profile page', () => {
    const html = renderToStaticMarkup(<PartnerNavigation active="profile" mobileOnly />);
    expect(html).toContain('sm:hidden');
    expect(html).toContain('aria-current="page"');
  });
});

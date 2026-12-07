import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/components/portal/CustomerMobileNav', () => ({
  CustomerMobileAccountActions: () => null,
}));
import CustomerTopbar from '@/app/customer-dashboard/components/CustomerTopbar';

describe('customer profile avatar', () => {
  it('shows a neutral skeleton instead of initials while loading', () => {
    const html = renderToStaticMarkup(
      <CustomerTopbar sidebarCollapsed={false} customerName="Ada Okafor" isLoading />
    );
    expect(html).toContain('Loading profile');
    expect(html).toContain('animate-pulse');
    expect(html).not.toContain('>AO<');
    expect(html).not.toContain('>SP<');
  });
  it('shows actual initials when loaded', () => {
    const html = renderToStaticMarkup(
      <CustomerTopbar sidebarCollapsed={false} customerName="Ada Okafor" />
    );
    expect(html).toContain('>AO<');
    expect(html).not.toContain('Loading profile');
  });
  it.each([undefined, '', '   ', '!!!'])(
    'uses a generic icon when the name is missing: %s',
    (name) => {
      const html = renderToStaticMarkup(
        <CustomerTopbar sidebarCollapsed={false} customerName={name} />
      );
      expect(html).toContain('lucide-user-round');
      expect(html).not.toContain('>SP<');
      expect(html).not.toContain('Loading profile');
    }
  );
});

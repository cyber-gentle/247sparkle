import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => ({ pathname: '/customer/orders/123' }));
vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: vi.fn() }),
}));
import {
  CustomerMobileNav,
  CustomerMobileAccountActions,
} from '@/components/portal/CustomerMobileNav';

describe('customer mobile navigation', () => {
  it('shows three destinations and marks the current section', () => {
    const markup = renderToStaticMarkup(<CustomerMobileNav />);
    expect(markup).toContain('href="/customer/dashboard"');
    expect(markup).toContain('href="/customer/orders"');
    expect(markup).toContain('href="/customer/certificates"');
    expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
    expect(markup).not.toContain('/customer/new-order');
  });

  it('hides the profile shortcut on the profile screen but retains sign out', () => {
    route.pathname = '/customer/profile';
    const markup = renderToStaticMarkup(<CustomerMobileAccountActions />);
    expect(markup).not.toContain('aria-label="Profile"');
    expect(markup).toContain('aria-label="Sign out"');
    route.pathname = '/customer/orders';
    expect(renderToStaticMarkup(<CustomerMobileAccountActions />)).toContain(
      'aria-label="Profile"'
    );
  });
});

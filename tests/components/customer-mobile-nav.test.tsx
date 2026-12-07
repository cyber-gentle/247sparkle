import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/customer/orders/123' }));
import { CustomerMobileNav } from '@/components/portal/CustomerMobileNav';

describe('customer mobile navigation', () => {
  it('shows three destinations and marks the current section', () => {
    const markup = renderToStaticMarkup(<CustomerMobileNav />);
    expect(markup).toContain('href="/customer/dashboard"');
    expect(markup).toContain('href="/customer/orders"');
    expect(markup).toContain('href="/customer/certificates"');
    expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
    expect(markup).not.toContain('/customer/new-order');
  });
});

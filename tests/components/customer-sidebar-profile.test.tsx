import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/customer/dashboard',
  useRouter: () => ({ push: vi.fn() }),
}));
import CustomerSidebar from '@/app/customer-dashboard/components/CustomerSidebar';

describe('customer sidebar identity', () => {
  it('shows only the first name in the branding area', () => {
    const markup = renderToStaticMarkup(
      <CustomerSidebar
        collapsed={false}
        onToggle={() => {}}
        customer={{ fullName: 'Ada Okafor', email: 'ada@example.test' }}
      />
    );
    expect(markup).toContain('>Ada</span>');
    expect(markup).not.toContain('Ada Okafor');
    expect(markup).not.toContain('ada@example.test');
    expect(markup).not.toContain('Customer Portal');
  });
});

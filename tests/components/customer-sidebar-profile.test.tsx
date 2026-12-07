import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/customer/dashboard',
  useRouter: () => ({ push: vi.fn() }),
}));
import CustomerSidebar, {
  formatSidebarDate,
} from '@/app/customer-dashboard/components/CustomerSidebar';

describe('customer sidebar branding', () => {
  it('formats a local date instead of showing customer information', () => {
    const markup = renderToStaticMarkup(<CustomerSidebar collapsed={false} onToggle={() => {}} />);
    expect(formatSidebarDate(new Date(2026, 11, 7, 12))).toBe('7th Dec 2026');
    expect(formatSidebarDate(new Date(2026, 0, 1, 12))).toBe('1st Jan 2026');
    expect(formatSidebarDate(new Date(2026, 0, 11, 12))).toBe('11th Jan 2026');
    expect(formatSidebarDate(new Date(2026, 0, 22, 12))).toBe('22nd Jan 2026');
    expect(markup).not.toContain('Ada Okafor');
    expect(markup).not.toContain('Customer Portal');
    expect(markup).toContain('w-44');
  });
});

'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { Toaster } from 'sonner';
import PortalShell from '@/components/portal/PortalShell';
import CustomerSidebar from '@/app/customer-dashboard/components/CustomerSidebar';
import NewOrderButton from '@/components/portal/NewOrderButton';

/** Routes that render without this shell. The dashboard has its own chrome. */
const BARE_ROUTES = ['/customer/login', '/customer/signup', '/customer/dashboard'];

/**
 * Persistent chrome for the customer portal.
 *
 * Living in a layout (rather than in each page) is what keeps the sidebar
 * mounted while navigating between Orders, Certificates, Profile and so on.
 */
export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (BARE_ROUTES.includes(pathname)) {
    return <>{children}</>;
  }

  return (
    <PortalShell
      storageKey="sparkle:customer-sidebar-collapsed"
      title="Customer Portal"
      sidebar={({ collapsed, onToggle, mobileOpen, onNavigate }) => (
        <CustomerSidebar
          collapsed={collapsed}
          onToggle={onToggle}
          mobileOpen={mobileOpen}
          onNavigate={onNavigate}
        />
      )}
    >
      <Toaster position="top-center" richColors />
      <div className={pathname.startsWith('/customer/new-order') ? '' : 'pb-24'}>{children}</div>
      <NewOrderButton />
    </PortalShell>
  );
}

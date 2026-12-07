import React from 'react';
import Link from 'next/link';
import { Home, Package, Wallet, UserRound } from 'lucide-react';

export type PartnerView = 'home' | 'orders' | 'earnings' | 'profile';

const items = [
  { key: 'home', label: 'Home', href: '/partner/dashboard#home', Icon: Home },
  { key: 'orders', label: 'Orders', href: '/partner/dashboard#orders', Icon: Package },
  { key: 'earnings', label: 'Earnings', href: '/partner/dashboard#earnings', Icon: Wallet },
  { key: 'profile', label: 'Profile', href: '/partner/profile', Icon: UserRound },
] as const;

export default function PartnerNavigation({
  active,
  onNavigate,
  mobileOnly = false,
}: {
  active: PartnerView;
  onNavigate?: (view: PartnerView) => void;
  mobileOnly?: boolean;
}) {
  return (
    <nav
      aria-label="Partner navigation"
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.05)] ${mobileOnly ? 'sm:hidden' : 'sm:static sm:mx-auto sm:max-w-5xl sm:border-0 sm:bg-transparent sm:px-6 sm:pt-4 sm:shadow-none'}`}
    >
      <div className="grid grid-cols-4 sm:flex sm:gap-2">
        {items.map(({ key, label, href, Icon }) => (
          <Link
            key={key}
            href={href}
            onClick={() => onNavigate?.(key)}
            aria-current={active === key ? 'page' : undefined}
            className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition sm:min-h-11 sm:flex-row sm:gap-2 sm:rounded-xl sm:px-5 sm:text-sm ${active === key ? 'text-[#1A0A5E] sm:bg-[#1A0A5E] sm:text-white' : 'text-slate-500 hover:text-[#1A0A5E] sm:hover:bg-slate-100'}`}
          >
            <Icon size={19} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

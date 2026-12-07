'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Home, Package, FileText, UserRound, LogOut } from 'lucide-react';

const items = [
  { label: 'Home', href: '/customer/dashboard', icon: Home },
  { label: 'Orders', href: '/customer/orders', icon: Package },
  { label: 'Certificates', href: '/customer/certificates', icon: FileText },
];

export function CustomerMobileNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Customer navigation"
      className="fixed inset-x-0 bottom-0 z-30 flex justify-center border-t border-white/60 bg-white/90 px-4 pt-2 shadow-[0_-4px_20px_rgba(26,10,94,0.08)] backdrop-blur-md lg:hidden"
      style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
    >
      <div className="flex w-full max-w-sm justify-center">
        {items.map(({ label, href, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1A0A5E] ${active ? 'text-[#1A0A5E]' : 'text-slate-500'}`}
            >
              <Icon size={20} aria-hidden="true" strokeWidth={active ? 2.5 : 1.8} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function CustomerMobileAccountActions() {
  const router = useRouter();
  const pathname = usePathname();
  async function signOut() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Sign out failed');
      router.push('/customer/login');
    } catch {
      const { toast } = await import('sonner');
      toast.error('Could not sign out. Please try again.');
    }
  }
  return (
    <div className="flex items-center gap-1 lg:hidden">
      {pathname !== '/customer/profile' && !pathname.startsWith('/customer/profile/') && (
        <Link
          href="/customer/profile"
          aria-label="Profile"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[#1A0A5E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1A0A5E]"
        >
          <UserRound size={20} aria-hidden="true" />
        </Link>
      )}
      <button
        type="button"
        onClick={signOut}
        aria-label="Sign out"
        className="flex h-11 w-11 items-center justify-center rounded-lg text-[#1A0A5E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1A0A5E]"
      >
        <LogOut size={20} aria-hidden="true" />
      </button>
    </div>
  );
}

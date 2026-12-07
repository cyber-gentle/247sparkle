'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';

/** A persistent shortcut for customers, hidden on the order form itself. */
export default function NewOrderButton() {
  const pathname = usePathname();
  if (pathname === '/customer/new-order' || pathname.startsWith('/customer/new-order/'))
    return null;

  return (
    <Link
      href="/customer/new-order"
      aria-label="Create a new order"
      className="fixed right-4 z-20 inline-flex min-h-12 items-center gap-2 rounded-full bg-[#1A0A5E] px-5 text-sm font-bold text-white shadow-lg shadow-[#1A0A5E]/25 transition hover:bg-[#2b1680] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1A0A5E] sm:right-6"
      style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }}
    >
      <Plus size={19} aria-hidden="true" />
      New order
    </Link>
  );
}

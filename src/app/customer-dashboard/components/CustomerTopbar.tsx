'use client';

import React from 'react';
import Link from 'next/link';
import AppLogo from '@/components/ui/AppLogo';
import { Search, UserRound } from 'lucide-react';
import { CustomerMobileAccountActions } from '@/components/portal/CustomerMobileNav';

interface CustomerTopbarProps {
  sidebarCollapsed: boolean;
  customerName?: string;
  isLoading?: boolean;
}

export default function CustomerTopbar({ customerName, isLoading = false }: CustomerTopbarProps) {
  const initials = (customerName ?? '')
    .trim()
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? '')
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="w-full flex items-center justify-between">
      {/* Left */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 lg:hidden">
          <AppLogo size={30} />
          <span className="text-base font-extrabold tracking-tight text-[#1A0A5E]">
            247<span className="text-[#CC0000]">Sparkle</span>
          </span>
        </div>
        <div className="relative hidden lg:block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search orders, invoices..."
            className="pl-9 pr-4 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]/20 focus:border-[#1A0A5E] w-64"
          />
        </div>
      </div>

      {/* Right */}
      <div className="flex items-center gap-3">
        <CustomerMobileAccountActions />
        {/* Customer Avatar & Profile Link */}
        <Link
          href="/customer/profile"
          className="hidden lg:flex items-center gap-2 p-1 rounded-xl hover:bg-slate-50 transition-colors group"
          title="View profile settings"
          aria-label="View profile settings"
        >
          <div className="w-8 h-8 rounded-full bg-[#1A0A5E] text-white text-xs font-bold flex items-center justify-center group-hover:ring-2 group-hover:ring-[#1A0A5E]/40 transition-all">
            {isLoading ? (
              <span
                className="h-8 w-8 rounded-full bg-slate-200 animate-pulse motion-reduce:animate-none"
                role="status"
                aria-label="Loading profile"
              />
            ) : initials ? (
              <span aria-hidden="true">{initials}</span>
            ) : (
              <UserRound size={18} aria-hidden="true" />
            )}
          </div>
          {customerName && (
            <span className="hidden md:inline text-xs font-semibold text-slate-700 group-hover:text-[#1A0A5E]">
              {customerName}
            </span>
          )}
        </Link>
      </div>
    </div>
  );
}

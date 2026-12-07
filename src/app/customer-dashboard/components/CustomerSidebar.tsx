'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import AppLogo from '@/components/ui/AppLogo';
import {
  LayoutDashboard,
  Package,
  FileText,
  User,
  LogOut,
  ChevronLeft,
  ChevronRight,
  MapPin,
} from 'lucide-react';
import { toast } from 'sonner';

export function formatSidebarDate(date: Date) {
  const day = date.getDate();
  const suffix =
    day % 100 >= 11 && day % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th';
  const month = new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(date);
  return `${day}${suffix} ${month} ${date.getFullYear()}`;
}

const NAV_ITEMS = [
  {
    id: 'nav-dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    href: '/customer/dashboard',
    badge: null,
  },
  { id: 'nav-orders', label: 'My Orders', icon: Package, href: '/customer/orders', badge: null },
  {
    id: 'nav-track',
    label: 'Track Order',
    icon: MapPin,
    href: '/customer/orders',
    badge: null,
  },
  {
    id: 'nav-certificates',
    label: 'Certificates',
    icon: FileText,
    href: '/customer/certificates',
    badge: null,
  },
  { id: 'nav-profile', label: 'Profile', icon: User, href: '/customer/profile', badge: null },
];

interface CustomerSidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen?: boolean;
  onNavigate?: () => void;
}

export default function CustomerSidebar({
  collapsed,
  onToggle,
  mobileOpen = false,
  onNavigate,
}: CustomerSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [today, setToday] = useState('');

  useEffect(() => {
    const refreshDate = () => setToday(formatSidebarDate(new Date()));
    refreshDate();
    const interval = window.setInterval(refreshDate, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    toast.success('Signed out');
    router.push('/customer/login');
  }

  return (
    <aside
      className={`fixed left-0 top-0 bottom-0 z-40 flex flex-col bg-[#1A0A5E] transition-all duration-300 ease-in-out ${
        collapsed ? 'w-16' : 'w-44'
      } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}
    >
      {/* Logo */}
      <div
        className={`flex items-center h-16 border-b border-white/10 px-4 ${collapsed ? 'justify-center' : 'gap-2.5'}`}
      >
        <AppLogo size={32} />
        {!collapsed && (
          <div className="flex flex-col leading-none overflow-hidden">
            <span className="font-extrabold text-base whitespace-nowrap">
              <span className="text-[#F5C200]">247</span>
              <span className="text-[#CC0000]"> Sparkle</span>
            </span>
            {today && (
              <span className="mt-1 truncate text-xs font-medium text-white/80">{today}</span>
            )}
          </div>
        )}
      </div>

      {/* Nav Items */}
      <nav className="flex-1 py-4 overflow-y-auto overflow-x-hidden">
        {!collapsed && (
          <p className="px-4 mb-2 text-[10px] font-bold tracking-widest uppercase text-white/30">
            Menu
          </p>
        )}
        <ul className="space-y-1 px-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 group relative ${
                    isActive
                      ? 'bg-[#F5C200] text-[#1A0A5E]'
                      : 'text-white/70 hover:bg-white/10 hover:text-white'
                  } ${collapsed ? 'justify-center' : ''}`}
                  title={collapsed ? item.label : undefined}
                >
                  <Icon size={18} className="shrink-0" />
                  {!collapsed && (
                    <>
                      <span className="text-sm font-semibold">{item.label}</span>
                      {item.badge && (
                        <span className="ml-auto bg-[#CC0000] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                          {item.badge}
                        </span>
                      )}
                    </>
                  )}
                  {collapsed && item.badge && (
                    <span className="absolute top-1 right-1 w-2 h-2 bg-[#CC0000] rounded-full" />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Bottom */}
      <div className="border-t border-white/10 p-2">
        <button
          onClick={handleLogout}
          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-white/60 hover:bg-white/10 hover:text-white transition-all duration-150 ${
            collapsed ? 'justify-center' : ''
          }`}
          title={collapsed ? 'Sign Out' : undefined}
        >
          <LogOut size={18} className="shrink-0" />
          {!collapsed && <span className="text-sm font-semibold">Sign Out</span>}
        </button>
      </div>

      {/* Collapse Toggle */}
      <button
        onClick={onToggle}
        className="hidden lg:flex absolute -right-3 top-20 w-6 h-6 rounded-full bg-[#F5C200] text-[#1A0A5E] items-center justify-center shadow-md hover:bg-[#E6B000] transition-colors z-50"
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
      </button>
    </aside>
  );
}

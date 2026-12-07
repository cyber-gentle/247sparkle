'use client';

import React, { useState, useEffect } from 'react';
import { Toaster } from 'sonner';
import CustomerSidebar from './components/CustomerSidebar';
import CustomerTopbar from './components/CustomerTopbar';
import NewOrderButton from '@/components/portal/NewOrderButton';
import CustomerKPICards from './components/CustomerKPICards';
import ActiveOrderTracker from './components/ActiveOrderTracker';
import RecentOrdersTable from './components/RecentOrdersTable';
import QuickActions from './components/QuickActions';
import CertificatesWidget from './components/CertificatesWidget';
import { Sparkles, Loader } from 'lucide-react';

interface CustomerProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
}

export default function CustomerDashboardPage() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [customer, setCustomer] = useState<CustomerProfile | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    async function loadDashboardData() {
      try {
        const [profileRes, ordersRes] = await Promise.all([
          fetch('/api/customer/profile'),
          fetch('/api/orders'),
        ]);

        if (!profileRes.ok || !ordersRes.ok) throw new Error('Dashboard data is unavailable');

        if (profileRes.ok) {
          const profileData = await profileRes.json();
          if (profileData.customer) {
            setCustomer(profileData.customer);
          }
        }

        if (ordersRes.ok) {
          const ordersData = await ordersRes.json();
          setOrders(ordersData.orders || []);
        }
      } catch (error) {
        console.error('Failed to load dashboard data:', error);
        setLoadError(true);
      } finally {
        setIsLoading(false);
      }
    }

    loadDashboardData();
  }, []);

  const totalOrders = orders.length;

  const activeOrders = orders.filter((o) =>
    [
      'PENDING',
      'PAID_UNASSIGNED',
      'RIDER_ASSIGNED',
      'PICKED_UP',
      'IN_CLEANING',
      'OUT_FOR_DELIVERY',
    ].includes(o.status)
  );

  const completedOrders = orders.filter((o) => o.status === 'COMPLETED');

  const totalSpent = orders
    .filter((o) => o.paymentStatus === 'PAID')
    .reduce((sum, o) => sum + (o.totalAmount || 0), 0);

  const mostActiveOrder = activeOrders[0] || null;

  const firstName = customer?.fullName ? customer.fullName.split(' ')[0] : 'there';

  return (
    <div className="min-h-screen bg-gray-50 flex">
      <Toaster position="top-center" richColors />
      <NewOrderButton />

      {/* Sidebar */}
      <CustomerSidebar
        collapsed={sidebarCollapsed && !mobileMenuOpen}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
        mobileOpen={mobileMenuOpen}
        onNavigate={() => setMobileMenuOpen(false)}
        customer={customer}
      />

      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Main Content */}
      <div
        className={`min-w-0 flex-1 flex flex-col min-h-screen transition-all duration-300 ${
          sidebarCollapsed ? 'lg:ml-16' : 'lg:ml-64'
        }`}
      >
        {/* Topbar */}
        <div
          className={`fixed top-0 left-0 right-0 z-30 h-16 bg-white border-b border-gray-100 flex items-center justify-between px-4 sm:px-6 transition-all duration-300 ${
            sidebarCollapsed ? 'lg:left-16' : 'lg:left-64'
          }`}
        >
          <CustomerTopbar
            sidebarCollapsed={sidebarCollapsed}
            onMobileMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}
            mobileMenuOpen={mobileMenuOpen}
            customerName={customer?.fullName}
          />
        </div>

        {/* Page Content */}
        <main className="flex-1 min-w-0 pt-24 pb-24 px-4 sm:px-6 xl:px-8 2xl:px-10 max-w-screen-2xl w-full mx-auto">
          {/* Greeting */}
          <div className="mb-6 flex items-start justify-between flex-wrap gap-4 pt-1">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Sparkles size={18} className="text-[#F5C200]" />
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-[0.16em]">
                  Customer Portal
                </span>
              </div>
              <h1 className="mt-2 text-2xl lg:text-3xl leading-tight font-extrabold tracking-tight text-[#1A0A5E]">
                Welcome back, {isLoading ? '...' : firstName} <span aria-hidden="true">👋</span>
              </h1>
              <p className="text-sm text-gray-500 mt-1">
                {isLoading ? (
                  'Loading your account summary...'
                ) : loadError ? (
                  'Your account summary is temporarily unavailable.'
                ) : activeOrders.length === 0 ? (
                  'No active orders right now. Ready to book laundry or certified fumigation?'
                ) : activeOrders.length === 1 ? (
                  <>
                    You have <strong className="text-[#CC0000]">1 active order</strong> currently in
                    progress.
                  </>
                ) : (
                  <>
                    You have{' '}
                    <strong className="text-[#CC0000]">{activeOrders.length} active orders</strong>{' '}
                    in progress.
                  </>
                )}
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-slate-500 bg-white border border-slate-200 rounded-xl px-3 py-2">
              Your account overview
            </div>
          </div>

          {loadError ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"
            >
              <p className="font-semibold">We couldn’t load your dashboard.</p>
              <p className="mt-1 text-amber-800">Please check your connection and try again.</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-4 min-h-11 rounded-xl bg-[#1A0A5E] px-4 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A0A5E]"
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              {/* KPI Cards */}
              <div className="mb-6">
                <CustomerKPICards
                  totalOrders={totalOrders}
                  activeOrders={activeOrders.length}
                  completedOrders={completedOrders.length}
                  totalSpent={totalSpent}
                  isLoading={isLoading}
                />
              </div>

              {/* Main Grid */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                {/* Active Tracker + Recent Orders — Left 2 cols */}
                <div className="xl:col-span-2 space-y-6">
                  <ActiveOrderTracker order={mostActiveOrder} isLoading={isLoading} />
                  <RecentOrdersTable />
                </div>

                {/* Right Column */}
                <div className="space-y-6">
                  <QuickActions />
                  <CertificatesWidget />
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

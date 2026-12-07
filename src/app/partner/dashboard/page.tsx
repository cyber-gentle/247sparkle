'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, ShieldAlert, Power, Loader, LogOut, Package, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import AppLogo from '@/components/ui/AppLogo';
import { formatOrderNumber } from '@/lib/order-utils';
import PartnerNavigation, { type PartnerView } from '../PartnerNavigation';

interface PartnerProfile {
  id: string;
  businessName: string;
  ownerName: string;
  approvalStatus: string;
  workloadStatus: string;
}

interface PartnerOrder {
  id: string;
  status: string;
  serviceType: string;
  partnerPayout: number;
  createdAt: string;
  canMarkReady: boolean;
  customer: { name: string; phone: string };
  rider: { name: string; phone: string } | null;
  itemCount: number;
}

const ORDER_STATUS_COLORS: Record<string, string> = {
  RIDER_ASSIGNED: 'bg-blue-100 text-blue-700',
  PICKED_UP: 'bg-indigo-100 text-indigo-700',
  IN_CLEANING: 'bg-purple-100 text-purple-700',
  OUT_FOR_DELIVERY: 'bg-cyan-100 text-cyan-700',
  COMPLETED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-red-100 text-red-700',
};

export default function PartnerDashboardPage() {
  const router = useRouter();
  const [partner, setPartner] = useState<PartnerProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isTogglingWorkload, setIsTogglingWorkload] = useState(false);
  const [activeOrders, setActiveOrders] = useState<PartnerOrder[]>([]);
  const [orderHistory, setOrderHistory] = useState<PartnerOrder[]>([]);
  const [view, setView] = useState<PartnerView>('home');
  const [orderView, setOrderView] = useState<'incoming' | 'history'>('incoming');
  const [ordersError, setOrdersError] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState('');

  useEffect(() => {
    const syncView = () => {
      const hash = window.location.hash.slice(1);
      setView(hash === 'orders' || hash === 'earnings' ? hash : 'home');
    };
    syncView();
    window.addEventListener('hashchange', syncView);
    return () => window.removeEventListener('hashchange', syncView);
  }, []);

  useEffect(() => {
    fetchProfile();
    fetchOrders();
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/partner/login');
  }

  const fetchProfile = async () => {
    try {
      const response = await fetch('/api/partner/profile', { credentials: 'include' });
      if (!response.ok) {
        if (response.status === 401) {
          router.push('/partner/login');
          return;
        }
        throw new Error('Failed to fetch profile');
      }
      const data = await response.json();
      setPartner(data.partner);
    } catch {
      toast.error('Failed to load dashboard');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchOrders = async () => {
    try {
      const response = await fetch('/api/partner/orders', { credentials: 'include' });
      if (response.status === 401) {
        router.push('/partner/login');
        return;
      }
      if (!response.ok) throw new Error('Failed to fetch orders');
      const data = await response.json();
      setActiveOrders(data.activeOrders ?? []);
      setOrderHistory(data.orderHistory ?? []);
      setOrdersError(false);
    } catch {
      setOrdersError(true);
      toast.error('Failed to load incoming orders');
    } finally {
      setOrdersLoading(false);
    }
  };

  const markReady = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      const response = await fetch(`/api/partner/orders/${orderId}/ready`, {
        method: 'PUT',
        credentials: 'include',
      });
      const data = await response.json();
      if (!response.ok) {
        toast.error(data.error ?? 'Failed to mark order ready');
        return;
      }
      toast.success('Order marked ready for pickup');
      fetchOrders();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyOrderId('');
    }
  };

  const toggleWorkload = async () => {
    if (!partner || partner.approvalStatus !== 'APPROVED') return;
    setIsTogglingWorkload(true);
    try {
      const newStatus = partner.workloadStatus === 'AVAILABLE' ? 'BUSY' : 'AVAILABLE';
      const response = await fetch('/api/partner/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ workloadStatus: newStatus }),
      });
      if (!response.ok) throw new Error('Failed to update workload');
      setPartner({ ...partner, workloadStatus: newStatus });
      toast.success(`Status set to ${newStatus === 'AVAILABLE' ? 'Available' : 'Busy'}`);
    } catch {
      toast.error('Failed to update workload status');
    } finally {
      setIsTogglingWorkload(false);
    }
  };

  if (isLoading) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Loader className="inline-block animate-spin text-[#1A0A5E]" size={32} />
          <p className="mt-4 text-gray-600">Loading dashboard...</p>
        </div>
      </main>
    );
  }

  const isApproved = partner?.approvalStatus === 'APPROVED';
  const isSuspended = partner?.approvalStatus === 'SUSPENDED';

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-purple-50">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <div className="shrink-0">
            <AppLogo size={40} src="/images/logo.jpeg" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              Partner workspace
            </p>
            <h1
              className="truncate text-base font-bold text-[#1A0A5E] sm:text-lg"
              title={partner?.businessName}
            >
              {partner?.businessName ?? 'Partner Dashboard'}
            </h1>
          </div>
          <button
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-red-50 hover:text-red-600 sm:w-auto sm:gap-2 sm:px-3"
          >
            <LogOut size={18} aria-hidden="true" />
            <span className="hidden text-sm font-semibold sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <PartnerNavigation
        active={view}
        onNavigate={(next) => {
          if (next !== 'profile') setView(next);
        }}
      />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-6 pb-24 sm:space-y-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#8b779f]">
              Your workspace
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-[#1A0A5E] sm:text-3xl">
              {view === 'orders'
                ? 'Orders'
                : view === 'earnings'
                  ? 'Earnings'
                  : 'Partner dashboard'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">Manage your business and incoming orders.</p>
          </div>
        </div>
        {/* Approval banners */}
        {!isApproved && !isSuspended && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 flex items-start gap-4">
            <Clock size={22} className="text-amber-500 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-amber-900">Account Pending Approval</p>
              <p className="text-sm text-amber-800 mt-1">
                Your partner application is under review. Once approved by an admin, you&apos;ll be
                able to update your business profile, bank details, and start receiving orders.
              </p>
            </div>
          </div>
        )}

        {isSuspended && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 flex items-start gap-4">
            <ShieldAlert size={22} className="text-red-500 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-red-900">Account Suspended</p>
              <p className="text-sm text-red-800 mt-1">
                Your account has been suspended. Contact{' '}
                <a href="mailto:info.247sparkle@gmail.com" className="underline">
                  info.247sparkle@gmail.com
                </a>{' '}
                for assistance.
              </p>
            </div>
          </div>
        )}

        {/* Workload toggle */}
        {view === 'home' && (
          <div
            className={`bg-white rounded-2xl border p-4 sm:p-6 shadow-sm ${!isApproved ? 'opacity-60 border-gray-100' : 'border-gray-200'}`}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#1A0A5E] flex items-center gap-2">
                  <Power size={20} />
                  Workload Status
                </h2>
                <p className="text-sm text-gray-600 mt-1">
                  {!isApproved
                    ? 'Available after account approval'
                    : partner?.workloadStatus === 'AVAILABLE'
                      ? 'You are accepting new orders'
                      : 'You are not accepting new orders'}
                </p>
              </div>
              <button
                onClick={toggleWorkload}
                role="switch"
                aria-label="Accepting new orders"
                aria-checked={partner?.workloadStatus === 'AVAILABLE' && isApproved}
                disabled={isTogglingWorkload || !isApproved}
                className={`relative inline-flex h-8 w-16 shrink-0 items-center rounded-full transition ${
                  partner?.workloadStatus === 'AVAILABLE' && isApproved
                    ? 'bg-green-500'
                    : 'bg-gray-300'
                } disabled:cursor-not-allowed`}
              >
                <span
                  className={`inline-block h-6 w-6 transform rounded-full bg-white transition ${
                    partner?.workloadStatus === 'AVAILABLE' && isApproved
                      ? 'translate-x-9'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        )}

        {view === 'home' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="font-bold text-[#1A0A5E]">Orders at a glance</h2>
            <p className="mt-1 text-sm text-slate-500">
              {ordersLoading
                ? 'Loading orders...'
                : ordersError
                  ? 'Orders are temporarily unavailable.'
                  : `${activeOrders.length} incoming order${activeOrders.length === 1 ? '' : 's'}`}
            </p>
            <a
              href="#orders"
              onClick={() => setView('orders')}
              className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-[#F5C200] px-4 text-sm font-bold text-[#1A0A5E]"
            >
              View orders
            </a>
          </div>
        )}
        {view === 'earnings' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-lg font-bold text-[#1A0A5E]">Payment records not set up yet</h3>
              <p className="mt-2 text-sm text-slate-600">
                Completed orders and partner payments aren&apos;t being recorded in Sparkle yet, so
                earnings totals are unavailable. They&apos;ll appear here once records are
                available.
              </p>
              <p className="mt-3 text-xs text-slate-500">
                If you believe you&apos;re owed payment, contact Sparkle support.
              </p>
            </section>

            <section
              aria-label="Sample earnings overview"
              className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-slate-700">Preview of how it will look</h3>
                <span className="rounded-full bg-[#F5C200] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#1A0A5E]">
                  Sample
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">Illustration only. Not your earnings.</p>

              <div className="mt-4 rounded-2xl bg-[#1A0A5E] p-5 text-white">
                <p className="text-xs font-semibold text-indigo-100">Total earned</p>
                <p className="mt-1 text-3xl font-extrabold tracking-tight">₦7,000</p>
                <p className="mt-1 text-xs text-indigo-200">From completed orders</p>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                    <span className="h-2 w-2 rounded-full bg-green-600" aria-hidden="true" />
                    Paid
                  </p>
                  <p className="mt-1.5 text-xl font-extrabold text-[#1A0A5E]">₦4,000</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                    <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                    Awaiting payment
                  </p>
                  <p className="mt-1.5 text-xl font-extrabold text-[#1A0A5E]">₦3,000</p>
                </div>
              </div>

              <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                <p className="border-b border-slate-100 px-4 py-3 text-xs font-bold text-slate-700">
                  Completed orders
                </p>
                {[
                  { id: '#345678', date: 'Completed 5 Dec 2026', amount: '₦3,000', paid: false },
                  { id: '#456789', date: 'Completed 25 Nov 2026', amount: '₦4,000', paid: true },
                ].map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 first:border-t-0"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#1A0A5E]">{row.id}</p>
                      <p className="text-xs text-slate-500">{row.date}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-slate-800">{row.amount}</p>
                      <span
                        className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          row.paid ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {row.paid ? 'Paid' : 'Awaiting payment'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-center text-[11px] text-slate-400">Sample figures only</p>
            </section>
          </div>
        )}
        {view === 'orders' && (
          <div
            role="group"
            aria-label="Order sections"
            className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1"
          >
            {(['incoming', 'history'] as const).map((section) => (
              <button
                key={section}
                type="button"
                aria-pressed={orderView === section}
                onClick={() => setOrderView(section)}
                className={`min-h-11 rounded-xl px-3 text-sm font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A0A5E] ${orderView === section ? 'bg-[#1A0A5E] text-white shadow-sm' : 'text-slate-600 hover:bg-white/70'}`}
              >
                {section === 'incoming' ? 'Incoming Orders' : 'History'}
              </button>
            ))}
          </div>
        )}

        {/* Incoming orders */}
        {view === 'orders' && orderView === 'incoming' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
            <div className="p-4 sm:p-6 sm:pb-4 border-b border-gray-100">
              <h2 className="text-lg font-bold text-[#1A0A5E] flex items-center gap-2">
                <Package size={20} />
                Incoming Orders
              </h2>
              <p className="text-sm text-gray-600 mt-1">
                {!isApproved
                  ? 'Available after approval'
                  : activeOrders.length > 0
                    ? `${activeOrders.length} active order${activeOrders.length === 1 ? '' : 's'}`
                    : 'No orders assigned yet'}
              </p>
            </div>

            <div className="p-4 sm:p-6">
              {ordersLoading ? (
                <div className="flex items-center justify-center py-8 text-gray-400">
                  <Loader className="animate-spin" size={24} />
                </div>
              ) : ordersError ? (
                <div className="py-8 text-center text-sm text-slate-600">
                  <p>We couldn&apos;t load your orders.</p>
                  <button
                    type="button"
                    className="mt-3 font-bold text-[#1A0A5E] underline"
                    onClick={() => {
                      setOrdersLoading(true);
                      fetchOrders();
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : !isApproved ? (
                <p className="text-sm text-gray-500 text-center py-8">
                  Orders assigned by admins will appear here once your account is approved.
                </p>
              ) : activeOrders.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">
                  No active orders. New pickups routed to your shop will appear here.
                </p>
              ) : (
                <div className="space-y-4">
                  {activeOrders.map((order) => (
                    <div
                      key={order.id}
                      className="border border-slate-200 bg-slate-50/50 rounded-xl p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-gray-900">
                            {order.customer.name} · {order.itemCount} item
                            {order.itemCount === 1 ? '' : 's'}
                          </p>
                          <p className="text-xs text-gray-500 mt-0.5">
                            {formatOrderNumber(order.id)} ·{' '}
                            {new Date(order.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
                            ORDER_STATUS_COLORS[order.status] ?? 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {order.status.replace(/_/g, ' ')}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600">
                        <span>
                          Customer:{' '}
                          <a
                            href={`tel:${order.customer.phone}`}
                            className="text-[#1A0A5E] font-medium"
                          >
                            {order.customer.phone || '—'}
                          </a>
                        </span>
                        {order.rider && (
                          <span>
                            Rider:{' '}
                            <a
                              href={`tel:${order.rider.phone}`}
                              className="text-[#1A0A5E] font-medium"
                            >
                              {order.rider.name}
                            </a>
                          </span>
                        )}
                        <span>
                          Payout:{' '}
                          <strong className="text-gray-900">
                            ₦{(order.partnerPayout ?? 0).toLocaleString('en-NG')}
                          </strong>
                        </span>
                      </div>

                      {order.canMarkReady && (
                        <button
                          onClick={() => markReady(order.id)}
                          disabled={busyOrderId === order.id}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#120843] disabled:opacity-60 sm:w-auto sm:self-start"
                        >
                          {busyOrderId === order.id ? (
                            <Loader size={16} className="animate-spin" />
                          ) : (
                            <CheckCheck size={16} />
                          )}
                          Mark Ready for Pickup
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Order history */}
        {view === 'orders' && orderView === 'history' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
            <div className="p-4 sm:p-6 sm:pb-4 border-b border-gray-100">
              <h2 className="text-lg font-bold text-[#1A0A5E]">Order History</h2>
            </div>
            <div className="p-4 sm:p-6 sm:pt-4 space-y-3">
              {ordersLoading ? (
                <p className="py-8 text-center text-sm text-slate-500">Loading orders...</p>
              ) : ordersError ? (
                <div className="py-8 text-center text-sm text-slate-600">
                  <p>We couldn&apos;t load your order history.</p>
                  <button
                    type="button"
                    className="mt-3 font-bold text-[#1A0A5E] underline"
                    onClick={() => {
                      setOrdersLoading(true);
                      fetchOrders();
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : orderHistory.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No order history yet.</p>
              ) : (
                orderHistory.map((order) => (
                  <div
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-3 border border-gray-100 rounded-xl px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-gray-900">
                        {formatOrderNumber(order.id)} · {order.customer.name}
                      </p>
                      <p className="text-xs text-gray-500">
                        {new Date(order.createdAt).toLocaleDateString()} · Payout:{' '}
                        <strong className="text-gray-800 font-semibold">
                          ₦{(order.partnerPayout ?? 0).toLocaleString('en-NG')}
                        </strong>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
                        ORDER_STATUS_COLORS[order.status] ?? 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {order.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

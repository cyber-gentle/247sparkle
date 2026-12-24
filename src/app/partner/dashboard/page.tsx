'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, ShieldAlert, Loader, LogOut, Package, CheckCheck, ChevronLeft } from 'lucide-react';
import { toast } from 'sonner';
import AppLogo from '@/components/ui/AppLogo';
import { formatOrderNumber } from '@/lib/order-utils';
import { koboToNaira } from '@/lib/money';
import { describeBooking } from '@/lib/booking-schedule';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import LiveBadge from '@/components/ui/LiveBadge';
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
  // Drop-off: the customer brings the items in and collects them, no rider.
  isDropoff?: boolean;
  canMarkReceived?: boolean;
  canHandOver?: boolean;
  customer: { name: string; phone: string };
  rider: { name: string; phone: string } | null;
  itemCount: number;
  partnerAcceptedAt?: string | null;
}

interface PartnerEarnings {
  available: boolean;
  totalEarnedKobo: number;
  paidKobo: number;
  awaitingPaymentKobo: number;
  completedOrders: {
    id: string;
    earnedKobo: number;
    earnedAmount: number;
    paymentStatus: 'PAID' | 'AWAITING' | 'REFUNDED';
    paidAt: string | null;
    completedAt: string;
    payoutFailed: boolean;
    customerName: string;
    serviceType: string;
  }[];
}

interface PartnerOrderDetail {
  id: string;
  status: string;
  serviceType: string;
  partnerPayout: number;
  createdAt: string;
  completedAt: string | null;
  canMarkReady: boolean;
  isDropoff?: boolean;
  canMarkReceived?: boolean;
  canHandOver?: boolean;
  // Present on the detail payload; the panel needs it to tell an unanswered
  // routed order from one this shop has already taken on.
  partnerAcceptedAt?: string | null;
  scheduledDate: string | null;
  scheduledTime: string | null;
  pickupOption: string | null;
  pickupAddress: string | null;
  deliveryAddress: string | null;
  customer: { name: string; phone: string };
  rider: { name: string; phone: string } | null;
  items: { id: string; itemName: string; quantity: number; isWhiteGroup: boolean }[];
}

const SERVICE_LABELS: Record<string, string> = {
  LAUNDRY: 'Laundry',
  HOME_CLEANING: 'Home cleaning',
  OFFICE_CLEANING: 'Office cleaning',
  FUMIGATION: 'Fumigation',
};

const PICKUP_LABELS: Record<string, string> = {
  HOME_PICKUP: 'Home pickup',
  PARTNER_DROPOFF: 'Customer drops off',
  ON_SITE: 'On-site service',
};

function formatNaira(kobo: number): string {
  return `₦${koboToNaira(kobo).toLocaleString('en-NG')}`;
}

/**
 * An order still waiting for this shop's accept/decline. It is unanswered from
 * the moment it is routed until the shop answers — including after the items
 * have already been handed over and the order is in cleaning.
 */
function needsShopAnswer(order: { status: string; partnerAcceptedAt?: string | null }) {
  // PAID_UNASSIGNED with a shop on it is a drop-off order awaiting its shop.
  return (
    (order.status === 'PAID_UNASSIGNED' ||
      order.status === 'PICKED_UP' ||
      order.status === 'IN_CLEANING') &&
    !order.partnerAcceptedAt
  );
}

/** The status as the shop should read it: a drop-off order has no delivery. */
function shopStatusLabel(order: { status: string; isDropoff?: boolean }) {
  if (order.isDropoff) {
    if (order.status === 'PAID_UNASSIGNED') return 'AWAITING DROP-OFF';
    if (order.status === 'OUT_FOR_DELIVERY') return 'READY TO COLLECT';
  }
  return order.status.replace(/_/g, ' ');
}

const ORDER_STATUS_COLORS: Record<string, string> = {
  RIDER_ASSIGNED: 'bg-blue-100 text-blue-700',
  PAID_UNASSIGNED: 'bg-amber-100 text-amber-700',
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
  const [activeOrders, setActiveOrders] = useState<PartnerOrder[]>([]);
  const [orderHistory, setOrderHistory] = useState<PartnerOrder[]>([]);
  const [view, setView] = useState<PartnerView>('home');
  const [orderView, setOrderView] = useState<'incoming' | 'history'>('incoming');
  const [ordersError, setOrdersError] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState('');

  // Declining needs a reason, so it opens a small sheet instead of firing
  // straight away: the admin needs to know why the order moved on.
  const [declineOrderId, setDeclineOrderId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [orderDetail, setOrderDetail] = useState<PartnerOrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [earnings, setEarnings] = useState<PartnerEarnings | null>(null);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [earningsError, setEarningsError] = useState(false);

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

  // Live view: new incoming orders and status changes appear without a reload.
  const refreshLive = useCallback(async () => {
    await fetchOrders();
  }, []);
  const { lastUpdated: ordersUpdated, isRefreshing } = useLiveRefresh(refreshLive, {
    intervalMs: 20_000,
    paused: Boolean(selectedOrderId),
  });

  useEffect(() => {
    if (view === 'earnings' || (view === 'home' && !earnings && !earningsLoading)) fetchEarnings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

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

  const fetchEarnings = async () => {
    setEarningsLoading(true);
    try {
      const response = await fetch('/api/partner/earnings', { credentials: 'include' });
      if (response.status === 401) {
        router.push('/partner/login');
        return;
      }
      if (!response.ok) throw new Error('Failed to load earnings');
      const data = await response.json();
      setEarnings(data);
      setEarningsError(false);
    } catch {
      setEarningsError(true);
    } finally {
      setEarningsLoading(false);
    }
  };

  const fetchOrderDetail = async (orderId: string) => {
    setDetailLoading(true);
    setDetailError(false);
    try {
      const response = await fetch(`/api/partner/orders/${orderId}`, { credentials: 'include' });
      if (response.status === 401) {
        router.push('/partner/login');
        return;
      }
      if (!response.ok) throw new Error('Failed to fetch order');
      const data = await response.json();
      setOrderDetail(data.order);
    } catch {
      setDetailError(true);
    } finally {
      setDetailLoading(false);
    }
  };

  const openOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    setOrderDetail(null);
    fetchOrderDetail(orderId);
  };

  const closeOrder = () => {
    setSelectedOrderId('');
    setOrderDetail(null);
    setDetailError(false);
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
      if (selectedOrderId === orderId) fetchOrderDetail(orderId);
    } catch {
      toast.error('Network error');
    } finally {
      setBusyOrderId('');
    }
  };

  // The two drop-off steps that only the shop can take: the customer's items
  // arrived, and the customer collected them.
  const markDropoffStep = async (orderId: string, step: 'received' | 'collected') => {
    setBusyOrderId(orderId);
    try {
      const response = await fetch(`/api/partner/orders/${orderId}/${step}`, {
        method: 'PUT',
        credentials: 'include',
      });
      const data = await response.json();
      if (!response.ok) {
        toast.error(data.error ?? 'Could not update the order');
        return;
      }
      toast.success(data.message ?? 'Order updated');
      fetchOrders();
      fetchEarnings();
      if (selectedOrderId === orderId) fetchOrderDetail(orderId);
    } catch {
      toast.error('Network error');
    } finally {
      setBusyOrderId('');
    }
  };

  const respondToOrder = async (orderId: string, action: 'ACCEPT' | 'DECLINE', reason?: string) => {
    setBusyOrderId(orderId);
    try {
      const response = await fetch(`/api/partner/orders/${orderId}/accept`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) {
        toast.error(data.error ?? 'Could not update the order');
        return;
      }
      toast.success(data.message ?? 'Order updated');
      setDeclineOrderId(null);
      setDeclineReason('');
      fetchOrders();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyOrderId('');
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

  // Home summary: what needs an answer, what's ready, and today's money.
  const ordersAwaitingAnswer = activeOrders.filter((order) => needsShopAnswer(order));
  const ordersReadyForPickup = activeOrders.filter((order) => order.canMarkReady);
  const todayKey = new Date().toDateString();
  const todayEarnedKobo = (earnings?.completedOrders ?? [])
    .filter((order) => order.completedAt && new Date(order.completedAt).toDateString() === todayKey)
    .reduce((sum, order) => sum + order.earnedKobo, 0);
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
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-sm text-slate-500">Manage your business and incoming orders.</p>
              <LiveBadge lastUpdated={ordersUpdated} isRefreshing={isRefreshing} />
            </div>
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

        {/* Shop status (read-only — change it in Profile) */}
        {view === 'home' && isApproved && (
          <a
            href="#profile"
            onClick={(event) => {
              event.preventDefault();
              router.push('/partner/profile');
            }}
            className="inline-flex w-fit items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 shadow-sm transition hover:border-slate-300"
            aria-label="Shop availability — manage in Profile"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                partner?.workloadStatus === 'AVAILABLE' ? 'bg-green-500' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            {partner?.workloadStatus === 'AVAILABLE'
              ? 'Open for new orders'
              : 'Closed to new orders'}
            <span className="font-medium text-slate-400">· Manage in Profile</span>
          </a>
        )}

        {view === 'home' && (
          <div className="space-y-4">
            {/* Needs attention */}
            {ordersAwaitingAnswer.length > 0 && (
              <section className="rounded-2xl border border-[#F5C200] bg-[#FFF8DB] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex gap-3">
                    <Clock
                      size={20}
                      className="mt-0.5 shrink-0 text-[#8a6d00]"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="font-bold text-[#5c4800]">
                        {ordersAwaitingAnswer.length} order
                        {ordersAwaitingAnswer.length === 1 ? '' : 's'} waiting for your answer
                      </h2>
                      <p className="mt-0.5 text-sm text-[#6b5600]">
                        Accept before the window closes, or the order goes to another shop.
                      </p>
                    </div>
                  </div>
                  <a
                    href="#orders"
                    onClick={() => setView('orders')}
                    className="inline-flex min-h-11 items-center rounded-xl bg-[#1A0A5E] px-4 text-sm font-bold text-white"
                  >
                    Review orders
                  </a>
                </div>
              </section>
            )}

            {/* Ready for pickup */}
            {ordersReadyForPickup.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex gap-3">
                    <CheckCheck
                      size={20}
                      className="mt-0.5 shrink-0 text-[#1A0A5E]"
                      aria-hidden="true"
                    />
                    <div>
                      <h2 className="font-bold text-[#1A0A5E]">
                        {ordersReadyForPickup.length} order
                        {ordersReadyForPickup.length === 1 ? '' : 's'} ready to hand over
                      </h2>
                      <p className="mt-0.5 text-sm text-slate-500">
                        Mark cleaning complete so a rider can collect.
                      </p>
                    </div>
                  </div>
                  <a
                    href="#orders"
                    onClick={() => setView('orders')}
                    className="inline-flex min-h-11 items-center rounded-xl border border-[#1A0A5E] px-4 text-sm font-bold text-[#1A0A5E]"
                  >
                    Open orders
                  </a>
                </div>
              </section>
            )}

            {/* Money today */}
            <section
              aria-label="Earnings summary"
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0">
                  <h2 className="font-bold text-[#1A0A5E]">Payouts</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Today&apos;s earnings and what&apos;s still outstanding.
                  </p>
                </div>
                <a
                  href="#earnings"
                  onClick={() => setView('earnings')}
                  className="text-sm font-bold text-[#1A0A5E] underline underline-offset-2"
                >
                  View earnings
                </a>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-3 sm:gap-3">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5 sm:block sm:p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Earned today
                  </p>
                  <p className="text-base font-extrabold tabular-nums text-[#1A0A5E] sm:mt-1 sm:text-lg">
                    {formatNaira(todayEarnedKobo)}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-green-50 px-3 py-2.5 sm:block sm:p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-green-700">
                    Paid
                  </p>
                  <p className="text-base font-extrabold tabular-nums text-green-800 sm:mt-1 sm:text-lg">
                    {formatNaira(earnings?.paidKobo ?? 0)}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-3 py-2.5 sm:block sm:p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">
                    Awaiting payment
                  </p>
                  <p className="text-base font-extrabold tabular-nums text-amber-800 sm:mt-1 sm:text-lg">
                    {formatNaira(earnings?.awaitingPaymentKobo ?? 0)}
                  </p>
                </div>
              </div>
            </section>

            {/* Active work */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="min-w-0">
                  <h2 className="font-bold text-[#1A0A5E]">In your shop</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {ordersLoading
                      ? 'Loading orders…'
                      : ordersError
                        ? 'Orders are temporarily unavailable.'
                        : `${activeOrders.length} active order${activeOrders.length === 1 ? '' : 's'}`}
                  </p>
                </div>
                <a
                  href="#orders"
                  onClick={() => setView('orders')}
                  className="inline-flex min-h-11 items-center rounded-xl bg-[#F5C200] px-4 text-sm font-bold text-[#1A0A5E]"
                >
                  View orders
                </a>
              </div>
              {!ordersLoading && !ordersError && activeOrders.length > 0 && (
                <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {activeOrders.slice(0, 3).map((order) => (
                    <li key={order.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setView('orders');
                          openOrder(order.id);
                        }}
                        className="w-full px-4 py-2.5 text-left transition hover:bg-slate-50"
                      >
                        <p className="truncate text-sm font-semibold text-slate-800">
                          {formatOrderNumber(order.id)} · {order.customer.name}
                        </p>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-xs text-slate-500">
                            {order.itemCount} item{order.itemCount === 1 ? '' : 's'} ·{' '}
                            {shopStatusLabel(order).toLowerCase()}
                          </p>
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              needsShopAnswer(order)
                                ? 'bg-[#1A0A5E] text-white'
                                : (ORDER_STATUS_COLORS[order.status] ?? 'bg-gray-100 text-gray-700')
                            }`}
                          >
                            {needsShopAnswer(order) ? 'Needs your answer' : 'In progress'}
                          </span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
        {view === 'earnings' && !selectedOrderId && (
          <div className="space-y-4">
            {earningsLoading && !earnings ? (
              <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-12 text-slate-400 shadow-sm">
                <Loader className="animate-spin" size={24} />
              </div>
            ) : earningsError ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-sm text-slate-600 shadow-sm">
                <p>We couldn&apos;t load your earnings.</p>
                <button
                  type="button"
                  className="mt-3 font-bold text-[#1A0A5E] underline"
                  onClick={fetchEarnings}
                >
                  Try again
                </button>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-[#1A0A5E] p-5 text-white shadow-sm">
                  <p className="text-xs font-semibold text-indigo-100">Total earned</p>
                  <p className="mt-1 text-3xl font-extrabold tracking-tight">
                    {formatNaira(earnings?.totalEarnedKobo ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-indigo-200">From completed orders</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      <span className="h-2 w-2 rounded-full bg-green-600" aria-hidden="true" />
                      Paid
                    </p>
                    <p className="mt-1.5 text-xl font-extrabold text-[#1A0A5E]">
                      {formatNaira(earnings?.paidKobo ?? 0)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                      Awaiting payment
                    </p>
                    <p className="mt-1.5 text-xl font-extrabold text-[#1A0A5E]">
                      {formatNaira(earnings?.awaitingPaymentKobo ?? 0)}
                    </p>
                  </div>
                </div>

                <section
                  aria-label="Completed orders"
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="border-b border-slate-100 px-4 py-3 sm:px-6">
                    <h3 className="text-sm font-bold text-[#1A0A5E]">Completed orders</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Orders count towards your earnings once completed.
                    </p>
                  </div>
                  {!earnings || earnings.completedOrders.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-slate-500 sm:px-6">
                      No completed orders yet. Orders appear here once they&apos;re delivered.
                    </p>
                  ) : (
                    earnings.completedOrders.map((order) => (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => openOrder(order.id)}
                        aria-label={`View details for ${formatOrderNumber(order.id)}`}
                        className="flex w-full items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left transition first:border-t-0 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1A0A5E] sm:px-6"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#1A0A5E]">
                            {formatOrderNumber(order.id)}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Completed {new Date(order.completedAt).toLocaleDateString()} ·{' '}
                            {order.customerName}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold text-slate-800">
                            {formatNaira(order.earnedKobo)}
                          </p>
                          <span
                            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              order.paymentStatus === 'PAID'
                                ? 'bg-green-100 text-green-700'
                                : order.paymentStatus === 'REFUNDED'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {order.paymentStatus === 'PAID'
                              ? 'Paid'
                              : order.paymentStatus === 'REFUNDED'
                                ? 'Refunded to customer'
                                : 'Awaiting payment'}
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </section>
              </>
            )}
          </div>
        )}
        {view === 'orders' && !selectedOrderId && (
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
        {view === 'orders' && !selectedOrderId && orderView === 'incoming' && (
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
                  No active orders. New orders routed to your shop will appear here.
                </p>
              ) : (
                <div className="space-y-4">
                  {activeOrders.map((order) => (
                    <div
                      key={order.id}
                      className="border border-slate-200 bg-slate-50/50 rounded-xl p-4 flex flex-col gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => openOrder(order.id)}
                        aria-label={`View details for ${formatOrderNumber(order.id)}`}
                        className="flex w-full flex-col gap-3 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A0A5E]"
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
                            {shopStatusLabel(order)}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600">
                          <span>
                            Customer:{' '}
                            <span className="font-medium text-[#1A0A5E]">
                              {order.customer.phone || '—'}
                            </span>
                          </span>
                          {order.rider && (
                            <span>
                              Rider:{' '}
                              <span className="font-medium text-[#1A0A5E]">{order.rider.name}</span>
                            </span>
                          )}
                          <span>
                            Payout:{' '}
                            <strong className="text-gray-900">
                              ₦{(order.partnerPayout ?? 0).toLocaleString('en-NG')}
                            </strong>
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1A0A5E] underline underline-offset-2">
                          View details
                        </span>
                      </button>

                      {needsShopAnswer(order) && (
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => respondToOrder(order.id, 'ACCEPT')}
                            disabled={busyOrderId === order.id}
                            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#F5C200] px-4 text-sm font-bold text-[#1A0A5E] transition hover:bg-[#E6B000] disabled:opacity-60"
                          >
                            <CheckCheck size={16} aria-hidden="true" />
                            Accept order
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeclineOrderId(order.id);
                              setDeclineReason('');
                            }}
                            disabled={busyOrderId === order.id}
                            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
                          >
                            Decline
                          </button>
                        </div>
                      )}

                      {declineOrderId === order.id && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                          <label
                            htmlFor={`decline-reason-${order.id}`}
                            className="text-xs font-bold uppercase tracking-wide text-amber-800"
                          >
                            Why can&apos;t you take this order?
                          </label>
                          <p className="mt-1 text-xs text-amber-800/80">
                            The customer&apos;s order goes to another shop, so tell us what got in
                            the way.
                          </p>
                          <textarea
                            id={`decline-reason-${order.id}`}
                            value={declineReason}
                            onChange={(e) => setDeclineReason(e.target.value.slice(0, 240))}
                            rows={2}
                            placeholder="e.g. Fully booked until Friday"
                            className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                          <div className="mt-2 flex gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                respondToOrder(order.id, 'DECLINE', declineReason.trim())
                              }
                              disabled={declineReason.trim().length < 3 || busyOrderId === order.id}
                              className="min-h-10 flex-1 rounded-lg bg-amber-600 px-3 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                            >
                              Confirm decline
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeclineOrderId(null);
                                setDeclineReason('');
                              }}
                              className="min-h-10 rounded-lg border border-amber-300 px-3 text-sm font-bold text-amber-800 transition hover:bg-amber-100"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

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
                          {order.isDropoff ? 'Mark Ready for Collection' : 'Mark Ready for Pickup'}
                        </button>
                      )}

                      {order.isDropoff &&
                        order.status === 'PAID_UNASSIGNED' &&
                        order.partnerAcceptedAt &&
                        !order.canMarkReceived && (
                          <p className="text-sm text-slate-600">
                            Accepted. The customer has been told to bring the items here.
                          </p>
                        )}

                      {order.canMarkReceived && (
                        <button
                          onClick={() => markDropoffStep(order.id, 'received')}
                          disabled={busyOrderId === order.id}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#120843] disabled:opacity-60 sm:w-auto sm:self-start"
                        >
                          {busyOrderId === order.id ? (
                            <Loader size={16} className="animate-spin" />
                          ) : (
                            <CheckCheck size={16} />
                          )}
                          Items received from customer
                        </button>
                      )}

                      {order.canHandOver && (
                        <button
                          onClick={() => markDropoffStep(order.id, 'collected')}
                          disabled={busyOrderId === order.id}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#120843] disabled:opacity-60 sm:w-auto sm:self-start"
                        >
                          {busyOrderId === order.id ? (
                            <Loader size={16} className="animate-spin" />
                          ) : (
                            <CheckCheck size={16} />
                          )}
                          Customer has collected
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Order detail */}
        {(view === 'orders' || view === 'earnings') && selectedOrderId && (
          <section
            aria-label="Order details"
            className="rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="flex items-center gap-3 border-b border-slate-100 p-4 sm:p-6">
              <button
                type="button"
                onClick={closeOrder}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-sm font-bold text-[#1A0A5E] transition hover:bg-slate-50"
              >
                <ChevronLeft size={18} aria-hidden="true" />
                Back
              </button>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-[#1A0A5E]">
                  {orderDetail ? formatOrderNumber(orderDetail.id) : 'Order details'}
                </h2>
                {orderDetail && (
                  <p className="text-xs text-slate-500">
                    Placed {new Date(orderDetail.createdAt).toLocaleString()}
                  </p>
                )}
              </div>
              {orderDetail && (
                <span
                  className={`ml-auto whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${
                    ORDER_STATUS_COLORS[orderDetail.status] ?? 'bg-gray-100 text-gray-700'
                  }`}
                >
                  {shopStatusLabel(orderDetail)}
                </span>
              )}
            </div>

            <div className="space-y-5 p-4 sm:p-6">
              {detailLoading ? (
                <div className="flex justify-center py-10 text-slate-400">
                  <Loader className="animate-spin" size={24} />
                </div>
              ) : detailError || !orderDetail ? (
                <div className="py-8 text-center text-sm text-slate-600">
                  <p>We couldn&apos;t load this order.</p>
                  <button
                    type="button"
                    className="mt-3 font-bold text-[#1A0A5E] underline"
                    onClick={() => fetchOrderDetail(selectedOrderId)}
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-[#1A0A5E] px-4 py-3 text-white">
                    <span className="text-sm font-semibold text-indigo-100">Payout</span>
                    <span className="text-xl font-extrabold">
                      ₦{orderDetail.partnerPayout.toLocaleString('en-NG')}
                    </span>
                  </div>

                  <div className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Service
                      </p>
                      <p className="mt-1 font-semibold text-slate-800">
                        {SERVICE_LABELS[orderDetail.serviceType] ?? orderDetail.serviceType}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Pickup
                      </p>
                      <p className="mt-1 font-semibold text-slate-800">
                        {orderDetail.pickupOption
                          ? (PICKUP_LABELS[orderDetail.pickupOption] ?? orderDetail.pickupOption)
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Customer
                      </p>
                      <p className="mt-1 font-semibold text-slate-800">
                        {orderDetail.customer.name}
                      </p>
                      {orderDetail.customer.phone && (
                        <a
                          href={`tel:${orderDetail.customer.phone}`}
                          className="text-sm font-medium text-[#1A0A5E] underline underline-offset-2"
                        >
                          {orderDetail.customer.phone}
                        </a>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Rider
                      </p>
                      {orderDetail.rider ? (
                        <>
                          <p className="mt-1 font-semibold text-slate-800">
                            {orderDetail.rider.name}
                          </p>
                          {orderDetail.rider.phone && (
                            <a
                              href={`tel:${orderDetail.rider.phone}`}
                              className="text-sm font-medium text-[#1A0A5E] underline underline-offset-2"
                            >
                              {orderDetail.rider.phone}
                            </a>
                          )}
                        </>
                      ) : (
                        <p className="mt-1 font-semibold text-slate-500">Not assigned</p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Pickup address
                      </p>
                      <p className="mt-1 text-slate-700">{orderDetail.pickupAddress ?? '—'}</p>
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Delivery address
                      </p>
                      <p className="mt-1 text-slate-700">{orderDetail.deliveryAddress ?? '—'}</p>
                    </div>
                    {describeBooking(orderDetail) && (
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                          {describeBooking(orderDetail)?.label}
                        </p>
                        <p className="mt-1 text-slate-700">{describeBooking(orderDetail)?.when}</p>
                      </div>
                    )}
                    {orderDetail.completedAt && (
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                          Completed
                        </p>
                        <p className="mt-1 text-slate-700">
                          {new Date(orderDetail.completedAt).toLocaleDateString()}
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                      Items
                    </p>
                    {orderDetail.items.length === 0 ? (
                      <p className="mt-1 text-sm text-slate-500">No item list for this service.</p>
                    ) : (
                      <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {orderDetail.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between px-4 py-2.5 text-sm"
                          >
                            <span className="text-slate-700">
                              {item.itemName}
                              {item.isWhiteGroup && (
                                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                  Whites
                                </span>
                              )}
                            </span>
                            <span className="font-bold text-slate-900">×{item.quantity}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* An unanswered order must be answered before anything else:
                      offering "Mark Ready" here let a shop skip the decision. */}
                  {needsShopAnswer(orderDetail) && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => respondToOrder(orderDetail.id, 'ACCEPT')}
                        disabled={busyOrderId === orderDetail.id}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#F5C200] px-4 text-sm font-bold text-[#1A0A5E] transition hover:bg-[#E6B000] disabled:opacity-60"
                      >
                        <CheckCheck size={16} aria-hidden="true" />
                        Accept order
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeclineOrderId(orderDetail.id);
                          setDeclineReason('');
                        }}
                        disabled={busyOrderId === orderDetail.id}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
                      >
                        Decline
                      </button>
                    </div>
                  )}

                  {declineOrderId === orderDetail.id && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                      <label
                        htmlFor={`decline-reason-detail-${orderDetail.id}`}
                        className="text-xs font-bold uppercase tracking-wide text-amber-800"
                      >
                        Why can&apos;t you take this order?
                      </label>
                      <p className="mt-1 text-xs text-amber-800/80">
                        The customer&apos;s order goes to another shop, so tell us what got in the
                        way.
                      </p>
                      <textarea
                        id={`decline-reason-detail-${orderDetail.id}`}
                        value={declineReason}
                        onChange={(e) => setDeclineReason(e.target.value.slice(0, 240))}
                        rows={2}
                        placeholder="e.g. Fully booked until Friday"
                        className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            respondToOrder(orderDetail.id, 'DECLINE', declineReason.trim())
                          }
                          disabled={
                            declineReason.trim().length < 3 || busyOrderId === orderDetail.id
                          }
                          className="min-h-10 flex-1 rounded-lg bg-amber-600 px-3 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                        >
                          Confirm decline
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeclineOrderId(null);
                            setDeclineReason('');
                          }}
                          className="min-h-10 rounded-lg border border-amber-300 px-3 text-sm font-bold text-amber-800 transition hover:bg-amber-100"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Anything in cleaning can be marked ready. An order can reach
                      cleaning before the shop tapped Accept (the rider hands the
                      items over first), and hiding the button there left the
                      shop with no way to finish it. */}
                  {orderDetail.canMarkReady && (
                    <button
                      onClick={() => markReady(orderDetail.id)}
                      disabled={busyOrderId === orderDetail.id}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#120843] disabled:opacity-60 sm:w-auto"
                    >
                      {busyOrderId === orderDetail.id ? (
                        <Loader size={16} className="animate-spin" />
                      ) : (
                        <CheckCheck size={16} />
                      )}
                      {orderDetail.isDropoff
                        ? 'Mark Ready for Collection'
                        : 'Mark Ready for Pickup'}
                    </button>
                  )}

                  {orderDetail.canMarkReceived && (
                    <button
                      onClick={() => markDropoffStep(orderDetail.id, 'received')}
                      disabled={busyOrderId === orderDetail.id}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#120843] disabled:opacity-60 sm:w-auto"
                    >
                      {busyOrderId === orderDetail.id ? (
                        <Loader size={16} className="animate-spin" />
                      ) : (
                        <CheckCheck size={16} />
                      )}
                      Items received from customer
                    </button>
                  )}

                  {orderDetail.canHandOver && (
                    <button
                      onClick={() => markDropoffStep(orderDetail.id, 'collected')}
                      disabled={busyOrderId === orderDetail.id}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#120843] disabled:opacity-60 sm:w-auto"
                    >
                      {busyOrderId === orderDetail.id ? (
                        <Loader size={16} className="animate-spin" />
                      ) : (
                        <CheckCheck size={16} />
                      )}
                      Customer has collected
                    </button>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* Order history */}
        {view === 'orders' && !selectedOrderId && orderView === 'history' && (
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
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => openOrder(order.id)}
                    aria-label={`View details for ${formatOrderNumber(order.id)}`}
                    className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-100 px-4 py-3 text-left transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A0A5E]"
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
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

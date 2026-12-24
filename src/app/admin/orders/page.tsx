'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader,
  Search,
  UserPlus,
  UserMinus,
  ArrowRightCircle,
  Store,
  Banknote,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatOrderNumber } from '@/lib/order-utils';
import { partnerPayoutDueKobo as partnerPayoutDue } from '@/lib/partner-payout-status';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { describeBooking } from '@/lib/booking-schedule';
import LiveBadge from '@/components/ui/LiveBadge';

type Order = {
  id: string;
  serviceType: string;
  pickupOption?: string | null;
  status: string;
  paymentStatus: string;
  totalAmount: number;
  createdAt: string;
  partnerAcceptedAt?: string | null;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  pickupAddress?: string | null;
  deliveryAddress?: string | null;
  customer: { user: { fullName: string; email: string; phone: string } };
  rider?: { user: { fullName: string } } | null;
  riderAcceptedAt?: string | null;
  partner?: { id: string; businessName: string } | null;
  partnerId?: string | null;
  commissions?: {
    partnerId: string | null;
    amountKobo: number;
    status: string;
    paidAt: string | null;
    batchId?: string | null;
  }[];
  cancellation?: { status: string } | null;
  items: { id: string }[];
};

type RiderOption = {
  id: string;
  approvalStatus: string;
  availabilityStatus: string;
  user: { fullName: string; email: string };
};

type PartnerOption = {
  id: string;
  businessName: string;
  approvalStatus: string;
  workloadStatus: string;
};

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700',
  PAID_UNASSIGNED: 'bg-amber-100 text-amber-700',
  RIDER_ASSIGNED: 'bg-blue-100 text-blue-700',
  SCHEDULED: 'bg-blue-100 text-blue-700',
  PICKED_UP: 'bg-indigo-100 text-indigo-700',
  IN_CLEANING: 'bg-purple-100 text-purple-700',
  IN_PROGRESS: 'bg-purple-100 text-purple-700',
  OUT_FOR_DELIVERY: 'bg-cyan-100 text-cyan-700',
  COMPLETED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-red-100 text-red-700',
};

const PAYMENT_COLORS: Record<string, string> = {
  PAID: 'bg-green-100 text-green-700',
  UNPAID: 'bg-rose-100 text-rose-700',
  FAILED: 'bg-red-100 text-red-700',
};

// Valid manual progression targets per current status. Mirrors the order state
// machine in src/lib/order-state.ts (excluding CANCELLED); the laundry track
// needs a rider while the on-site track (fumigation/cleaning) is riderless —
// the API enforces the pairing, this map just drives the dropdown.
const NEXT_STATUSES: Record<string, string[]> = {
  PAID_UNASSIGNED: ['SCHEDULED'],
  RIDER_ASSIGNED: ['PICKED_UP'],
  PICKED_UP: ['IN_CLEANING'],
  IN_CLEANING: ['OUT_FOR_DELIVERY'],
  SCHEDULED: ['IN_PROGRESS'],
  IN_PROGRESS: ['COMPLETED'],
  OUT_FOR_DELIVERY: ['COMPLETED'],
};

const isDropoff = (order: { serviceType: string; pickupOption?: string | null }) =>
  order.serviceType === 'LAUNDRY' && order.pickupOption === 'PARTNER_DROPOFF';

// A paid drop-off order goes to a shop, not a rider, so its first step is the
// shop receiving the items.
function nextStatusesFor(order: {
  status: string;
  serviceType: string;
  pickupOption?: string | null;
}) {
  if (isDropoff(order) && order.status === 'PAID_UNASSIGNED') return ['IN_CLEANING'];
  return NEXT_STATUSES[order.status];
}

/** When and where the customer expects us. */
function BookedFor({ order }: { order: Order }) {
  const booking = describeBooking(order);
  // A drop-off customer comes to the shop, so their address is not a visit.
  const address = isDropoff(order) ? null : (order.pickupAddress ?? order.deliveryAddress);
  if (!booking && !address) return <>—</>;
  return (
    <>
      {booking && (
        <p className="font-semibold text-slate-800">
          {booking.label}: {booking.when}
        </p>
      )}
      {address && <p className="text-xs text-slate-500">{address}</p>}
    </>
  );
}

// A shop can be chosen until one accepts the order, and changed once the items
// have been collected, in case the record names a shop that does not have them.
function canRouteToPartner(order: Order) {
  if (['PICKED_UP', 'IN_CLEANING'].includes(order.status)) return true;
  return isDropoff(order) && order.status === 'PAID_UNASSIGNED' && !order.partnerAcceptedAt;
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [riders, setRiders] = useState<RiderOption[]>([]);
  const [partners, setPartners] = useState<PartnerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [busyId, setBusyId] = useState('');
  // Per-order form state, keyed by order id.
  const [riderSelections, setRiderSelections] = useState<Record<string, string>>({});
  const [statusSelections, setStatusSelections] = useState<Record<string, string>>({});
  const [partnerSelections, setPartnerSelections] = useState<Record<string, string>>({});

  useEffect(() => {
    loadRiders();
    loadPartners();
  }, []);

  // The server does the searching, so it covers every order and not just the
  // page on screen. Only the newest request may update the list: an older, slower
  // one would otherwise replace the results of what was typed since.
  const latestRequest = useRef(0);
  const fetchOrders = useCallback(async () => {
    const request = ++latestRequest.current;
    const params = new URLSearchParams({ page: String(page) });
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (search.trim()) params.set('q', search.trim());
    const res = await fetch(`/api/admin/orders?${params}`);
    if (!res.ok) throw new Error('Failed to load orders');
    const data = await res.json();
    if (request !== latestRequest.current) return;
    setOrders(data.orders ?? []);
    setTotal(data.total ?? 0);
    setPageSize(data.pageSize ?? 50);
  }, [page, search, statusFilter]);
  const { lastUpdated, isRefreshing } = useLiveRefresh(fetchOrders, { intervalMs: 20_000 });

  const load = useCallback(async () => {
    try {
      await fetchOrders();
    } catch {
      toast.error('Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [fetchOrders]);

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  async function loadRiders() {
    try {
      const res = await fetch(
        '/api/admin/riders?approvalStatus=APPROVED&availabilityStatus=WORKING',
        {
          cache: 'no-store',
        }
      );
      const data = await res.json();
      setRiders(
        (data.riders ?? []).filter(
          (r: RiderOption) => r.approvalStatus === 'APPROVED' && r.availabilityStatus === 'WORKING'
        )
      );
    } catch {
      // Non-fatal: assignment UI simply shows no options until retried.
    }
  }

  async function loadPartners() {
    try {
      const res = await fetch('/api/admin/partners');
      const data = await res.json();
      setPartners(
        (data.partners ?? []).filter((p: PartnerOption) => p.approvalStatus === 'APPROVED')
      );
    } catch {
      // Non-fatal: routing UI simply shows no options until retried.
    }
  }

  async function payPartner(orderId: string) {
    if (
      !window.confirm(
        'Pay this partner for this order by Paystack transfer now? This sends real money.'
      )
    ) {
      return;
    }
    setBusyId(orderId);
    try {
      const res = await fetch(`/api/admin/partner-payouts/${orderId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Payout failed');
        return;
      }
      if (data.state === 'paid' || data.state === 'already-paid') {
        toast.success('Partner paid');
      } else {
        toast.success('Transfer sent — awaiting Paystack confirmation');
      }
      load();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function assignPartner(orderId: string) {
    const partnerId = partnerSelections[orderId];
    if (!partnerId) {
      toast.error('Select a partner first');
      return;
    }
    const order = orders.find((o) => o.id === orderId);
    const shop = partners.find((p) => p.id === partnerId)?.businessName ?? 'this shop';
    if (
      order?.status === 'IN_CLEANING' &&
      !window.confirm(
        `Record this order as being at ${shop}? Only do this if ${shop} has the items: they will be asked to finish the order and will be paid for it.`
      )
    ) {
      return;
    }
    setBusyId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/assign-partner`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Routing failed');
        return;
      }
      toast.success('Order routed to partner');
      load();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function assignRider(orderId: string) {
    const riderId = riderSelections[orderId];
    if (!riderId) {
      toast.error('Select a rider first');
      return;
    }
    setBusyId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/assign`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ riderId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Assignment failed');
        return;
      }
      toast.success('Rider assigned');
      load();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function removeRider(order: Order) {
    const name = order.rider?.user.fullName ?? 'this rider';
    const warning =
      order.status === 'OUT_FOR_DELIVERY'
        ? ` If ${name} has already collected the items from the shop, get them back first.`
        : '';
    if (
      !window.confirm(
        `Remove ${name} from this order? They will be told, and will not be paid for this trip.${warning}`
      )
    ) {
      return;
    }
    setBusyId(order.id);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/assign`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not remove the rider');
        return;
      }
      toast.success(data.message);
      load();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function updateStatus(orderId: string) {
    const status =
      statusSelections[orderId] ??
      (() => {
        const found = orders.find((o) => o.id === orderId);
        return found ? nextStatusesFor(found)?.[0] : undefined;
      })();
    if (!status) {
      toast.error('Select a status first');
      return;
    }
    setBusyId(orderId);
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Status update failed');
        return;
      }
      toast.success(`Order moved to ${status.replace(/_/g, ' ').toLowerCase()}`);
      load();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const statuses = [
    'ALL',
    'PENDING',
    'PAID_UNASSIGNED',
    'RIDER_ASSIGNED',
    'PICKED_UP',
    'IN_CLEANING',
    'OUT_FOR_DELIVERY',
    'SCHEDULED',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
  ];

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-10">
      <section className="mx-auto w-full max-w-7xl space-y-6">
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
            Admin Portal
          </p>
          <h1 className="mt-2 text-3xl font-extrabold text-[#1A0A5E]">Orders Management</h1>
          <div className="mt-1">
            <LiveBadge lastUpdated={lastUpdated} isRefreshing={isRefreshing} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Monitor all platform orders across every service type and status.
          </p>
          <div className="mt-4 flex gap-3">
            <Link
              href="/admin/dashboard"
              className="rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-semibold text-white"
            >
              Dashboard
            </Link>
            <Link
              href="/admin/riders"
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Riders
            </Link>
            <Link
              href="/admin/pricing"
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Pricing
            </Link>
          </div>
        </header>

        {/* Search + filter */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by customer, email, order ID, or service…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s === 'ALL' ? 'All Statuses' : s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader className="animate-spin text-[#1A0A5E]" size={28} />
            </div>
          ) : orders.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">No orders found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Order</th>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Service</th>
                    <th className="px-5 py-3">Booked for</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Payment</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Rider</th>
                    <th className="px-5 py-3">Partner</th>
                    <th className="px-5 py-3">Ordered</th>
                    <th className="px-5 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr
                      key={order.id}
                      className="border-b border-slate-100 hover:bg-slate-50 transition"
                    >
                      <td className="px-5 py-4 font-mono text-xs text-slate-500">
                        {formatOrderNumber(order.id)}
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-800">
                          {order.customer.user.fullName}
                        </p>
                        <p className="text-xs text-slate-500">{order.customer.user.phone}</p>
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        {order.serviceType.replace(/_/g, ' ')}
                      </td>
                      <td className="min-w-[13rem] px-5 py-4 text-slate-600">
                        <BookedFor order={order} />
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_COLORS[order.status] ?? 'bg-slate-100 text-slate-600'}`}
                        >
                          {order.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-bold ${PAYMENT_COLORS[order.paymentStatus] ?? 'bg-slate-100 text-slate-600'}`}
                        >
                          {order.paymentStatus}
                        </span>
                      </td>
                      <td className="px-5 py-4 font-semibold text-[#1A0A5E]">
                        ₦{(order.totalAmount ?? 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        {order.rider?.user.fullName ?? '—'}
                        {order.rider && !order.riderAcceptedAt ? (
                          <span className="mt-0.5 block text-[11px] font-semibold text-amber-700">
                            Awaiting acceptance
                          </span>
                        ) : null}
                        {order.rider &&
                          ['RIDER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(order.status) && (
                            <button
                              onClick={() => removeRider(order)}
                              disabled={busyId === order.id}
                              className="mt-1 flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-red-600 hover:underline disabled:opacity-50"
                            >
                              <UserMinus size={12} aria-hidden="true" /> Remove rider
                            </button>
                          )}
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        {order.partner?.businessName ?? '—'}
                      </td>
                      <td className="px-5 py-4 text-slate-500">
                        {new Date(order.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-4">
                        {busyId === order.id ? (
                          <Loader size={16} className="animate-spin text-slate-400" />
                        ) : order.paymentStatus === 'PAID' &&
                          order.serviceType === 'LAUNDRY' &&
                          !isDropoff(order) &&
                          (order.status === 'PAID_UNASSIGNED' ||
                            (order.status === 'OUT_FOR_DELIVERY' && !order.rider)) ? (
                          <div className="flex items-center gap-1.5">
                            <select
                              value={riderSelections[order.id] ?? ''}
                              onFocus={() => loadRiders()}
                              onChange={(e) =>
                                setRiderSelections((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
                            >
                              <option value="">
                                {riders.length === 0
                                  ? 'No riders on duty'
                                  : order.status === 'OUT_FOR_DELIVERY'
                                    ? 'Assign delivery rider…'
                                    : 'Assign pickup rider…'}
                              </option>
                              {riders.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.user.fullName} (On Duty)
                                </option>
                              ))}
                            </select>
                            <button
                              onClick={() => assignRider(order.id)}
                              title={
                                order.status === 'OUT_FOR_DELIVERY'
                                  ? 'Assign delivery rider'
                                  : 'Assign pickup rider'
                              }
                              className="rounded-lg bg-[#1A0A5E] p-1.5 text-white hover:bg-[#2a1a7e]"
                            >
                              <UserPlus size={14} />
                            </button>
                          </div>
                        ) : nextStatusesFor(order) &&
                          (order.rider ||
                            // The pickup rider is done once the items reach the shop.
                            order.status === 'IN_CLEANING' ||
                            order.serviceType !== 'LAUNDRY' ||
                            isDropoff(order)) ? (
                          <div className="flex items-center gap-1.5">
                            {partnerPayoutDue(order) && (
                              <button
                                onClick={() => payPartner(order.id)}
                                title="Pay this partner now by Paystack transfer"
                                className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                              >
                                <Banknote size={14} />
                              </button>
                            )}
                            {canRouteToPartner(order) && (
                              <select
                                value={partnerSelections[order.id] ?? ''}
                                onChange={(e) =>
                                  setPartnerSelections((prev) => ({
                                    ...prev,
                                    [order.id]: e.target.value,
                                  }))
                                }
                                title="Route to cleaning partner"
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
                              >
                                <option value="">
                                  {order.partner ? 'Move to another shop…' : 'Route to partner…'}
                                </option>
                                {partners
                                  .filter((p) => p.id !== order.partner?.id)
                                  .map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.businessName}
                                      {p.workloadStatus === 'AVAILABLE' ? ' ●' : ' ○'}
                                    </option>
                                  ))}
                              </select>
                            )}
                            {canRouteToPartner(order) && (
                              <button
                                onClick={() => assignPartner(order.id)}
                                title="Route order to selected partner"
                                className="rounded-lg bg-[#1A0A5E] p-1.5 text-white hover:bg-[#2a1a7e]"
                              >
                                <Store size={14} />
                              </button>
                            )}
                            <select
                              value={statusSelections[order.id] ?? nextStatusesFor(order)[0]}
                              onChange={(e) =>
                                setStatusSelections((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
                            >
                              {nextStatusesFor(order).map((s) => (
                                <option key={s} value={s}>
                                  {s.replace(/_/g, ' ')}
                                </option>
                              ))}
                            </select>
                            <button
                              onClick={() => updateStatus(order.id)}
                              title="Advance order status"
                              className="rounded-lg bg-[#F5C200] p-1.5 text-[#1A0A5E] hover:bg-[#E6B000]"
                            >
                              <ArrowRightCircle size={14} />
                            </button>
                          </div>
                        ) : partnerPayoutDue(order) ? (
                          <button
                            onClick={() => payPartner(order.id)}
                            title="Pay this partner now by Paystack transfer"
                            className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                          >
                            <Banknote size={14} />
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {total > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-sm text-slate-600">
              <span>
                {total.toLocaleString()} order{total === 1 ? '' : 's'} · page {page} of {pageCount}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((current) => current - 1)}
                  disabled={page <= 1}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage((current) => current + 1)}
                  disabled={page >= pageCount}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

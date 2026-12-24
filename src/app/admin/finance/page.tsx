'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Loader,
  TrendingUp,
  Wallet,
  DollarSign,
  Clock,
  Banknote,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatOrderNumber } from '@/lib/order-utils';

type Order = {
  id: string;
  totalAmount: number;
  paymentStatus: string;
  serviceType: string;
  createdAt: string;
  commissions: { amount: number; status: string; riderId?: string; partnerId?: string }[];
};

type Outstanding = {
  partnerId: string;
  businessName: string;
  amountKobo: number;
  orderCount: number;
};

type Batch = {
  id: string;
  partnerId: string;
  businessName: string;
  batchDate: string;
  amountKobo: number;
  orderCount: number;
  status: string;
  failureReason: string | null;
  paidAt: string | null;
};

type Stats = {
  totalRevenue: number;
  paidRevenue: number;
  totalCommissions: number;
  pendingCommissions: number;
  orderCount: number;
  paidOrderCount: number;
};

export default function AdminFinancePage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [outstanding, setOutstanding] = useState<Outstanding[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [runningPayouts, setRunningPayouts] = useState(false);

  useEffect(() => {
    load();
    loadPayouts();
  }, []);

  async function loadPayouts() {
    setPayoutsLoading(true);
    try {
      const res = await fetch('/api/admin/partner-payouts');
      if (!res.ok) throw new Error('Failed to load payouts');
      const data = await res.json();
      setOutstanding(data.outstanding ?? []);
      setBatches(data.batches ?? []);
    } catch {
      toast.error('Failed to load partner payouts');
    } finally {
      setPayoutsLoading(false);
    }
  }

  async function runPayouts() {
    if (
      !window.confirm(
        'Pay every partner their outstanding completed orders now, one Paystack transfer each?'
      )
    ) {
      return;
    }
    setRunningPayouts(true);
    try {
      const res = await fetch('/api/admin/partner-payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RUN_NOW' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Payout run failed');
        return;
      }
      toast.success(
        `${data.paid} partner${data.paid === 1 ? '' : 's'} paid, ${data.processing} processing, ${data.failed} failed`
      );
      loadPayouts();
    } catch {
      toast.error('Payout run failed');
    } finally {
      setRunningPayouts(false);
    }
  }

  async function retryBatch(batch: Batch) {
    if (
      !window.confirm(
        `Retry paying ${batch.businessName} ₦${(batch.amountKobo / 100).toLocaleString()} by Paystack transfer? Paystack is checked first, so a transfer that already went through is not sent again.`
      )
    ) {
      return;
    }
    setRunningPayouts(true);
    try {
      const res = await fetch('/api/admin/partner-payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RETRY_BATCH', batchId: batch.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Retry failed');
      } else {
        toast.success(
          data.state === 'processing'
            ? 'Transfer sent — awaiting Paystack confirmation'
            : 'Partner paid'
        );
      }
      loadPayouts();
    } catch {
      toast.error('Retry failed');
    } finally {
      setRunningPayouts(false);
    }
  }

  async function reconcilePayouts() {
    setRunningPayouts(true);
    try {
      const res = await fetch('/api/admin/partner-payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RECONCILE' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Reconcile failed');
        return;
      }
      toast.success(`Checked ${data.reconciled.checked}, settled ${data.reconciled.settled}`);
      loadPayouts();
    } catch {
      toast.error('Reconcile failed');
    } finally {
      setRunningPayouts(false);
    }
  }

  const outstandingTotalKobo = outstanding.reduce((sum, row) => sum + row.amountKobo, 0);

  async function load() {
    try {
      const res = await fetch('/api/admin/orders');
      const data = await res.json();
      const all: Order[] = data.orders ?? [];
      setOrders(all);

      const totalRevenue = all.reduce((s, o) => s + o.totalAmount, 0);
      const paidRevenue = all
        .filter((o) => o.paymentStatus === 'PAID')
        .reduce((s, o) => s + o.totalAmount, 0);
      const allCommissions = all.flatMap((o) => o.commissions ?? []);
      const totalCommissions = allCommissions.reduce((s, c) => s + c.amount, 0);
      const pendingCommissions = allCommissions
        .filter((c) => c.status === 'PENDING')
        .reduce((s, c) => s + c.amount, 0);

      setStats({
        totalRevenue,
        paidRevenue,
        totalCommissions,
        pendingCommissions,
        orderCount: all.length,
        paidOrderCount: all.filter((o) => o.paymentStatus === 'PAID').length,
      });
    } catch {
      toast.error('Failed to load finance data');
    } finally {
      setLoading(false);
    }
  }

  const recentPaid = orders.filter((o) => o.paymentStatus === 'PAID').slice(0, 20);

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-10">
      <section className="mx-auto w-full max-w-7xl space-y-6">
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
            Admin Portal
          </p>
          <h1 className="mt-2 text-3xl font-extrabold text-[#1A0A5E]">Finance</h1>
          <p className="mt-1 text-sm text-slate-600">
            Revenue, commissions, and transaction overview.
          </p>
          <div className="mt-4 flex gap-3">
            <Link
              href="/admin/dashboard"
              className="rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-semibold text-white"
            >
              Dashboard
            </Link>
            <Link
              href="/admin/orders"
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Orders
            </Link>
          </div>
        </header>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader className="animate-spin text-[#1A0A5E]" size={28} />
          </div>
        ) : (
          <>
            {/* KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Total Revenue',
                  value: `₦${(stats?.totalRevenue ?? 0).toLocaleString()}`,
                  sub: `${stats?.orderCount ?? 0} orders`,
                  icon: TrendingUp,
                  color: 'text-[#1A0A5E]',
                },
                {
                  label: 'Paid Revenue',
                  value: `₦${(stats?.paidRevenue ?? 0).toLocaleString()}`,
                  sub: `${stats?.paidOrderCount ?? 0} paid orders`,
                  icon: DollarSign,
                  color: 'text-green-600',
                },
                {
                  label: 'Total Commissions',
                  value: `₦${(stats?.totalCommissions ?? 0).toLocaleString()}`,
                  sub: 'Rider + partner',
                  icon: Wallet,
                  color: 'text-purple-600',
                },
                {
                  label: 'Pending Commissions',
                  value: `₦${(stats?.pendingCommissions ?? 0).toLocaleString()}`,
                  sub: 'Awaiting payout',
                  icon: Clock,
                  color: 'text-amber-600',
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.label}
                    className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        {card.label}
                      </p>
                      <Icon size={20} className={card.color} />
                    </div>
                    <p className={`text-2xl font-extrabold ${card.color}`}>{card.value}</p>
                    <p className="text-xs text-slate-500 mt-1">{card.sub}</p>
                  </div>
                );
              })}
            </div>

            {/* Partner payouts */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
                <div>
                  <h2 className="font-bold text-[#1A0A5E]">Partner payouts</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    End-of-day batches: one Paystack transfer per partner for all completed orders
                    that day. Paid automatically the next day, after 1:00 AM Lagos time.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={reconcilePayouts}
                    disabled={runningPayouts}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-60"
                  >
                    Check status
                  </button>
                  <button
                    type="button"
                    onClick={runPayouts}
                    disabled={runningPayouts || outstanding.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A0A5E] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                  >
                    {runningPayouts ? (
                      <Loader className="animate-spin" size={14} />
                    ) : (
                      <Banknote size={14} />
                    )}
                    Run payouts now
                  </button>
                </div>
              </div>

              {payoutsLoading ? (
                <div className="flex justify-center py-10">
                  <Loader className="animate-spin text-[#1A0A5E]" size={22} />
                </div>
              ) : (
                <div className="grid gap-6 p-6 lg:grid-cols-2">
                  <div>
                    <div className="mb-3 flex items-baseline justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Outstanding
                      </h3>
                      <span className="text-sm font-extrabold text-[#1A0A5E]">
                        ₦{(outstandingTotalKobo / 100).toLocaleString()}
                      </span>
                    </div>
                    {outstanding.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">
                        Nothing outstanding — every completed order is paid.
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {outstanding.map((row) => (
                          <li
                            key={row.partnerId}
                            className="flex items-center justify-between px-4 py-2.5 text-sm"
                          >
                            <span className="font-medium text-slate-800">{row.businessName}</span>
                            <span className="text-right">
                              <span className="block font-bold text-[#1A0A5E]">
                                ₦{(row.amountKobo / 100).toLocaleString()}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {row.orderCount} order{row.orderCount === 1 ? '' : 's'}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
                      Recent batches
                    </h3>
                    {batches.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">
                        No payout batches yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {batches.map((batch) => (
                          <li
                            key={batch.id}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-slate-800">
                                {batch.businessName}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {new Date(batch.batchDate).toLocaleDateString()} ·{' '}
                                {batch.orderCount} order{batch.orderCount === 1 ? '' : 's'}
                              </p>
                              {batch.failureReason && (
                                <p className="text-[11px] font-medium text-red-600">
                                  {batch.failureReason}
                                </p>
                              )}
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="font-bold text-[#1A0A5E]">
                                ₦{(batch.amountKobo / 100).toLocaleString()}
                              </p>
                              <span
                                className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  batch.status === 'PAID'
                                    ? 'bg-green-100 text-green-700'
                                    : batch.status === 'FAILED'
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-amber-100 text-amber-700'
                                }`}
                              >
                                {batch.status === 'PAID' && (
                                  <CheckCircle2 size={10} aria-hidden="true" />
                                )}
                                {batch.status}
                              </span>
                              {(batch.status === 'FAILED' || batch.status === 'PENDING') && (
                                <button
                                  type="button"
                                  onClick={() => retryBatch(batch)}
                                  disabled={runningPayouts}
                                  className="ml-2 text-xs font-bold text-[#1A0A5E] underline disabled:opacity-50"
                                >
                                  Retry
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Recent paid orders */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100">
                <h2 className="font-bold text-[#1A0A5E]">Recent Paid Transactions</h2>
              </div>
              {recentPaid.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  No paid transactions yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Order</th>
                        <th className="px-5 py-3">Service</th>
                        <th className="px-5 py-3">Amount</th>
                        <th className="px-5 py-3">Commission</th>
                        <th className="px-5 py-3">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentPaid.map((order) => {
                        const commission = (order.commissions ?? []).reduce(
                          (s, c) => s + c.amount,
                          0
                        );
                        return (
                          <tr
                            key={order.id}
                            className="border-b border-slate-100 hover:bg-slate-50"
                          >
                            <td className="px-5 py-3 font-mono text-xs text-slate-500">
                              {formatOrderNumber(order.id)}
                            </td>
                            <td className="px-5 py-3 text-slate-600">
                              {order.serviceType.replace(/_/g, ' ')}
                            </td>
                            <td className="px-5 py-3 font-semibold text-[#1A0A5E]">
                              ₦{(order.totalAmount ?? 0).toLocaleString()}
                            </td>
                            <td className="px-5 py-3 text-purple-600 font-semibold">
                              {commission > 0 ? `₦${commission.toLocaleString()}` : '—'}
                            </td>
                            <td className="px-5 py-3 text-slate-500">
                              {new Date(order.createdAt).toLocaleDateString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

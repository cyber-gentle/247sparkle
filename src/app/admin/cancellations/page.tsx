'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader, CheckCircle2, XCircle, Ban } from 'lucide-react';
import { toast } from 'sonner';
import { formatOrderNumber } from '@/lib/order-utils';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import LiveBadge from '@/components/ui/LiveBadge';

type Request = {
  id: string;
  type: 'CANCEL' | 'REFUND';
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'COMPLETED';
  createdAt: string;
  adminNote: string | null;
  refundAmount: number | null;
  refundReference: string | null;
  order: { id: string; status: string; paymentStatus: string; totalAmount: number };
  customer: { name: string; phone: string | null };
};

// Nothing collected yet, so an approved refund also stops the order.
const NOT_STARTED = ['PENDING', 'PAID_UNASSIGNED', 'RIDER_ASSIGNED', 'SCHEDULED'];

const STATUS_STYLES: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700',
  APPROVED: 'bg-blue-100 text-blue-700',
  DECLINED: 'bg-slate-200 text-slate-700',
  COMPLETED: 'bg-green-100 text-green-700',
};

export default function AdminCancellationsPage() {
  const [requests, setRequests] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [refundRefs, setRefundRefs] = useState<Record<string, string>>({});
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});
  const [shopPaid, setShopPaid] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/cancellations');
    if (!res.ok) throw new Error('Failed to load requests');
    const data = await res.json();
    setRequests(data.requests ?? []);
  }, []);

  useEffect(() => {
    load()
      .catch(() => toast.error('Failed to load requests'))
      .finally(() => setLoading(false));
  }, [load]);

  const { lastUpdated, isRefreshing } = useLiveRefresh(load, { intervalMs: 30_000 });

  async function decide(
    id: string,
    action: 'APPROVE' | 'DECLINE' | 'MARK_REFUNDED',
    extra: Record<string, unknown> = {}
  ) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/cancellations/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Could not update request');
        return;
      }
      toast.success('Request updated');
      load();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  function approve(request: Request) {
    const { status, paymentStatus } = request.order;
    const consequence =
      request.type === 'REFUND' && !NOT_STARTED.includes(status)
        ? 'The order carries on, so the customer gets their items back.'
        : 'The order will be cancelled.';
    const items = ['PICKED_UP', 'IN_CLEANING', 'OUT_FOR_DELIVERY'].includes(status)
      ? ' The items have already been collected, so your terms give no refund: decline unless you want to make an exception. If you approve, arrange their return yourself.'
      : '';
    const refund =
      paymentStatus === 'PAID' ? ' You then send the refund in Paystack and record it here.' : '';
    const message =
      status === 'COMPLETED'
        ? `Approve this refund?${refund}`
        : `Approve this request? ${consequence}${request.type === 'CANCEL' ? items : ''}${refund}`;
    if (window.confirm(message)) decide(request.id, 'APPROVE');
  }

  function markRefunded(request: Request) {
    const amount = Number(refundAmounts[request.id] ?? request.order.totalAmount);
    if (!(amount > 0) || amount > request.order.totalAmount) {
      toast.error('Enter the amount you refunded, up to what the customer paid');
      return;
    }
    decide(request.id, 'MARK_REFUNDED', {
      refundAmount: amount,
      refundReference: refundRefs[request.id]?.trim() || undefined,
      ...(request.order.status === 'COMPLETED' ? { payShop: shopPaid[request.id] ?? false } : {}),
    });
  }

  const pending = requests.filter(
    (r) => r.status === 'PENDING' || (r.status === 'APPROVED' && r.order.paymentStatus === 'PAID')
  );

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-5xl space-y-6">
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
            Admin Portal
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-extrabold text-[#1A0A5E]">
              Cancellation &amp; refund requests
            </h1>
            <LiveBadge lastUpdated={lastUpdated} isRefreshing={isRefreshing} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            If the order was paid, send the refund from your Paystack dashboard, then record it
            here. The shop is not paid for an order while its request is open.
          </p>
        </header>

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader className="animate-spin text-[#1A0A5E]" size={28} />
          </div>
        ) : pending.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm text-slate-500">
            No requests waiting.
          </p>
        ) : (
          <div className="space-y-4">
            {pending.map((request) => (
              <article
                key={request.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[#1A0A5E]">
                      {formatOrderNumber(request.order.id)} · {request.customer.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {new Date(request.createdAt).toLocaleString()} · Order status{' '}
                      {request.order.status.replace(/_/g, ' ').toLowerCase()} ·{' '}
                      {request.order.paymentStatus.toLowerCase()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                      {request.type}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${STATUS_STYLES[request.status]}`}
                    >
                      {request.status}
                    </span>
                  </div>
                </div>

                <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  {request.reason}
                </p>

                {request.status === 'PENDING' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => approve(request)}
                      disabled={busyId === request.id}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#1A0A5E] px-4 text-sm font-bold text-white disabled:opacity-60"
                    >
                      <CheckCircle2 size={15} /> Approve
                      {request.type === 'CANCEL' ? ' cancellation' : ' refund'}
                    </button>
                    <button
                      type="button"
                      onClick={() => decide(request.id, 'DECLINE')}
                      disabled={busyId === request.id}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600 disabled:opacity-60"
                    >
                      <XCircle size={15} /> Decline
                    </button>
                  </div>
                )}

                {request.status === 'APPROVED' && (
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div className="min-w-[220px] flex-1">
                      <label
                        htmlFor={`ref-${request.id}`}
                        className="block text-xs font-bold uppercase tracking-wide text-slate-600"
                      >
                        Paystack refund reference
                      </label>
                      <input
                        id={`ref-${request.id}`}
                        value={refundRefs[request.id] ?? ''}
                        onChange={(e) =>
                          setRefundRefs((prev) => ({ ...prev, [request.id]: e.target.value }))
                        }
                        placeholder="e.g. refund-abc123"
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
                      />
                    </div>
                    <div className="w-36">
                      <label
                        htmlFor={`amount-${request.id}`}
                        className="block text-xs font-bold uppercase tracking-wide text-slate-600"
                      >
                        Refunded (₦)
                      </label>
                      <input
                        id={`amount-${request.id}`}
                        type="number"
                        min={1}
                        max={request.order.totalAmount}
                        value={refundAmounts[request.id] ?? String(request.order.totalAmount)}
                        onChange={(e) =>
                          setRefundAmounts((prev) => ({ ...prev, [request.id]: e.target.value }))
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
                      />
                    </div>
                    {request.order.status === 'COMPLETED' && (
                      <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={shopPaid[request.id] ?? false}
                          onChange={(e) =>
                            setShopPaid((prev) => ({ ...prev, [request.id]: e.target.checked }))
                          }
                        />
                        Pay the shop
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => markRefunded(request)}
                      disabled={busyId === request.id}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-green-600 px-4 text-sm font-bold text-white disabled:opacity-60"
                    >
                      <Ban size={15} /> Mark refunded
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

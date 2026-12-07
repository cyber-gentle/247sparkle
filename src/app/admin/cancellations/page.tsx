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
    if (action === 'APPROVE' && !window.confirm('Approve this request?')) return;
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

  const pending = requests.filter((r) => r.status === 'PENDING' || r.status === 'APPROVED');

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
            Approving a cancellation moves the order to Cancelled. Refunds are sent from your
            Paystack dashboard, then marked here with the reference.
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
                      onClick={() => decide(request.id, 'APPROVE')}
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

                {request.status === 'APPROVED' && request.type === 'REFUND' && (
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
                    <button
                      type="button"
                      onClick={() =>
                        decide(request.id, 'MARK_REFUNDED', {
                          refundReference: refundRefs[request.id]?.trim() || undefined,
                        })
                      }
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

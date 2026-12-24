'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CheckCircle, XCircle, ShieldOff, ShieldCheck, Loader, Wallet } from 'lucide-react';
import { toast } from 'sonner';

type Rider = {
  id: string;
  facePhotoUrl?: string | null;
  approvalStatus: string;
  availabilityStatus: string;
  verificationStatus: string;
  verificationReason?: string | null;
  faceMatchScore?: number | null;
  verificationAttempts: number;
  lastVerificationAt?: string | null;
  walletBalance: number;
  createdAt: string;
  user: { fullName: string; email: string; phone: string };
  _count: { assignedOrders: number; commissions: number };
};

type Withdrawal = {
  id: string;
  amount: number;
  status: string;
  requestedAt: string;
  processedAt?: string | null;
  rider: {
    id: string;
    walletBalanceKobo: number;
    bankName: string | null;
    accountNumber: string | null;
    accountName: string | null;
    user: { fullName: string; email: string; phone: string };
  };
};

const STATUS_COLORS: Record<string, string> = {
  APPROVED: 'bg-green-100 text-green-700',
  PENDING: 'bg-amber-100 text-amber-700',
  REJECTED: 'bg-red-100 text-red-700',
  SUSPENDED: 'bg-gray-100 text-gray-600',
};

const VERIFICATION_LABELS: Record<string, { label: string; className: string }> = {
  UNVERIFIED: { label: 'Not verified', className: 'bg-slate-100 text-slate-600' },
  PENDING_REVIEW: { label: 'Needs review', className: 'bg-amber-100 text-amber-800' },
  VERIFIED: { label: 'Verified', className: 'bg-green-100 text-green-700' },
  FAILED: { label: 'Failed', className: 'bg-red-100 text-red-700' },
};

const WITHDRAWAL_STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700',
  PAID: 'bg-green-100 text-green-700',
  REJECTED: 'bg-red-100 text-red-700',
};

export default function AdminRidersPage() {
  const [riders, setRiders] = useState<Rider[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [loading, setLoading] = useState(true);
  const [withdrawalsLoading, setWithdrawalsLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [filter, setFilter] = useState('ALL');

  useEffect(() => {
    load();
    loadWithdrawals();
  }, []);

  async function load() {
    try {
      const res = await fetch('/api/admin/riders');
      const data = await res.json();
      setRiders(data.riders ?? []);
    } catch {
      toast.error('Failed to load riders');
    } finally {
      setLoading(false);
    }
  }

  async function loadWithdrawals() {
    try {
      const res = await fetch('/api/admin/withdrawals');
      const data = await res.json();
      setWithdrawals(data.withdrawals ?? []);
    } catch {
      toast.error('Failed to load withdrawal requests');
    } finally {
      setWithdrawalsLoading(false);
    }
  }

  async function processWithdrawal(id: string, action: 'MARK_PAID' | 'REJECT') {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/withdrawals/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Action failed');
        return;
      }
      setWithdrawals((prev) =>
        prev.map((w) => (w.id === id ? { ...w, status: data.withdrawal.status } : w))
      );
      toast.success(
        action === 'MARK_PAID'
          ? 'Withdrawal marked as paid'
          : 'Withdrawal rejected and wallet refunded'
      );
      // Wallet balances and approval views may have changed — refresh both.
      load();
      loadWithdrawals();
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function updateRider(id: string, action: 'APPROVE' | 'REJECT' | 'SUSPEND') {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/riders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Action failed');
        return;
      }
      setRiders((prev) =>
        prev.map((r) => (r.id === id ? { ...r, approvalStatus: data.rider.approvalStatus } : r))
      );
      toast.success(`Rider ${action.toLowerCase()}d`);
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function decideVerification(id: string, decision: 'APPROVE' | 'REJECT') {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/riders/${id}/verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Action failed');
        return;
      }
      setRiders((prev) =>
        prev.map((r) =>
          r.id === id
            ? { ...r, verificationStatus: data.status, verificationReason: data.reason ?? null }
            : r
        )
      );
      toast.success(
        decision === 'APPROVE'
          ? 'Identity approved — the rider is now verified'
          : 'Identity rejected'
      );
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  async function resetAttempts(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/riders/${id}/verification`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: 'Reset by admin so the rider can retry today' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Action failed');
        return;
      }
      setRiders((prev) => prev.map((r) => (r.id === id ? { ...r, verificationAttempts: 0 } : r)));
      toast.success('Attempts reset — the rider can try again now');
    } catch {
      toast.error('Network error');
    } finally {
      setBusyId('');
    }
  }

  const pendingReviews = riders.filter((r) => r.verificationStatus === 'PENDING_REVIEW');
  const unconfigured = riders.filter((r) =>
    (r.verificationReason ?? '').toLowerCase().includes('not configured')
  );

  const filtered =
    filter === 'REVIEW'
      ? pendingReviews
      : filter === 'ALL'
        ? riders
        : riders.filter((r) => r.approvalStatus === filter);

  const counts = {
    ALL: riders.length,
    REVIEW: pendingReviews.length,
    PENDING: riders.filter((r) => r.approvalStatus === 'PENDING').length,
    APPROVED: riders.filter((r) => r.approvalStatus === 'APPROVED').length,
    SUSPENDED: riders.filter((r) => r.approvalStatus === 'SUSPENDED').length,
  };

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-10">
      <section className="mx-auto w-full max-w-7xl space-y-6">
        {/* Header */}
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
            Admin Portal
          </p>
          <h1 className="mt-2 text-3xl font-extrabold text-[#1A0A5E]">Riders Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Approve applications, monitor availability, and manage rider accounts.
          </p>
          <div className="mt-4 flex gap-3">
            <Link
              href="/admin/dashboard"
              className="rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-semibold text-white"
            >
              Dashboard
            </Link>
            <Link
              href="/admin/partners"
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Partners
            </Link>
            <Link
              href="/admin/orders"
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Orders
            </Link>
          </div>
        </header>

        {/* Filter tabs */}
        <div className="flex gap-2 flex-wrap">
          {(['ALL', 'REVIEW', 'PENDING', 'APPROVED', 'SUSPENDED'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${filter === s ? 'bg-[#1A0A5E] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:border-[#1A0A5E]'}`}
            >
              {s === 'REVIEW' ? 'Face review' : s}{' '}
              <span className="ml-1 opacity-70">({counts[s]})</span>
            </button>
          ))}
        </div>

        {/* A misconfigured provider is our fault, not the riders': say so loudly. */}
        {unconfigured.length > 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm font-bold text-red-900">
              Identity checks are not configured on this deployment
            </p>
            <p className="mt-1 text-xs text-red-800">
              {unconfigured.length} rider{unconfigured.length === 1 ? ' has' : 's have'} a &quot;not
              configured&quot; reason. Set DOJAH_APP_ID, DOJAH_SECRET_KEY and DOJAH_ENV on the host.
              Those attempts were not counted against anyone.
            </p>
          </div>
        )}

        {/* Face review queue — borderline matches a human has to decide. */}
        {filter === 'REVIEW' && (
          <div className="rounded-2xl border border-amber-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-5 py-4">
              <ShieldCheck size={16} className="text-amber-700" />
              <h2 className="text-sm font-bold uppercase tracking-wide text-amber-900">
                Face match review
              </h2>
              <span className="ml-auto text-xs text-amber-800">
                Scores of 60–74 land here. Below 60 fails automatically.
              </span>
            </div>
            {pendingReviews.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Nothing to review right now.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {pendingReviews.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                    {r.facePhotoUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={r.facePhotoUrl}
                        alt={r.user.fullName}
                        className="h-14 w-14 rounded-full border border-slate-200 object-cover"
                      />
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1A0A5E]/10 font-bold text-[#1A0A5E]">
                        {r.user.fullName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-800">{r.user.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {r.user.email} · {r.user.phone || 'no phone'}
                      </p>
                      {r.verificationReason && (
                        <p className="mt-1 text-xs text-slate-600">{r.verificationReason}</p>
                      )}
                    </div>

                    <div className="text-center">
                      <p className="text-2xl font-extrabold text-amber-700">
                        {r.faceMatchScore != null ? `${Math.round(r.faceMatchScore)}%` : '—'}
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        face match
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => decideVerification(r.id, 'APPROVE')}
                        disabled={busyId === r.id}
                        className="rounded-xl bg-green-600 px-3 py-2 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-60"
                      >
                        Approve identity
                      </button>
                      <button
                        onClick={() => decideVerification(r.id, 'REJECT')}
                        disabled={busyId === r.id}
                        className="rounded-xl bg-red-500 px-3 py-2 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-60"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => resetAttempts(r.id)}
                        disabled={busyId === r.id}
                        title="Clear today's attempt count so this rider can try again"
                        className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:border-slate-400 disabled:opacity-60"
                      >
                        Reset tries
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Table */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader className="animate-spin text-[#1A0A5E]" size={28} />
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">No riders found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Rider</th>
                    <th className="px-5 py-3">Phone</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Identity</th>
                    <th className="px-5 py-3">Availability</th>
                    <th className="px-5 py-3">Orders</th>
                    <th className="px-5 py-3">Wallet</th>
                    <th className="px-5 py-3">Joined</th>
                    <th className="px-5 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((rider) => (
                    <tr
                      key={rider.id}
                      className="border-b border-slate-100 hover:bg-slate-50 transition"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          {rider.facePhotoUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={rider.facePhotoUrl}
                              alt={rider.user.fullName}
                              className="h-9 w-9 rounded-full object-cover border border-slate-200 shadow-xs"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-full bg-[#1A0A5E]/10 text-[#1A0A5E] flex items-center justify-center font-bold text-xs">
                              {rider.user.fullName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="font-semibold text-slate-800">{rider.user.fullName}</p>
                            <p className="text-xs text-slate-500">{rider.user.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-slate-600">{rider.user.phone || '—'}</td>
                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_COLORS[rider.approvalStatus] ?? 'bg-slate-100 text-slate-600'}`}
                        >
                          {rider.approvalStatus}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        {(() => {
                          const v = VERIFICATION_LABELS[rider.verificationStatus] ?? {
                            label: rider.verificationStatus,
                            className: 'bg-slate-100 text-slate-600',
                          };
                          return (
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-2.5 py-1 text-xs font-bold ${v.className}`}
                              >
                                {v.label}
                              </span>
                              {rider.faceMatchScore != null && (
                                <span className="text-xs text-slate-500">
                                  {Math.round(rider.faceMatchScore)}%
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`text-xs font-semibold ${rider.availabilityStatus === 'WORKING' ? 'text-green-600' : 'text-slate-400'}`}
                        >
                          {rider.availabilityStatus === 'WORKING' ? '● On Duty' : '○ Off Duty'}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-slate-600">{rider._count.assignedOrders}</td>
                      <td className="px-5 py-4 font-semibold text-[#1A0A5E]">
                        ₦{(rider.walletBalance ?? 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-4 text-slate-500">
                        {new Date(rider.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-4">
                        {busyId === rider.id ? (
                          <Loader size={16} className="animate-spin text-slate-400" />
                        ) : (
                          <div className="flex gap-1.5">
                            {rider.approvalStatus !== 'APPROVED' && (
                              <button
                                onClick={() => updateRider(rider.id, 'APPROVE')}
                                title="Approve"
                                className="rounded-lg bg-green-600 p-1.5 text-white hover:bg-green-700"
                              >
                                <CheckCircle size={14} />
                              </button>
                            )}
                            {rider.approvalStatus === 'PENDING' && (
                              <button
                                onClick={() => updateRider(rider.id, 'REJECT')}
                                title="Reject"
                                className="rounded-lg bg-red-500 p-1.5 text-white hover:bg-red-600"
                              >
                                <XCircle size={14} />
                              </button>
                            )}
                            {rider.approvalStatus === 'APPROVED' && (
                              <button
                                onClick={() => updateRider(rider.id, 'SUSPEND')}
                                title="Suspend"
                                className="rounded-lg bg-amber-500 p-1.5 text-white hover:bg-amber-600"
                              >
                                <ShieldOff size={14} />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {/* Withdrawal Requests */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-4">
            <Wallet size={16} className="text-[#1A0A5E]" />
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-600">
              Withdrawal Requests
            </h2>
            <span className="ml-auto text-xs text-slate-400">
              Mark requests paid after completing the bank transfer; rejecting refunds the rider
              wallet.
            </span>
          </div>
          {withdrawalsLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader className="animate-spin text-[#1A0A5E]" size={24} />
            </div>
          ) : withdrawals.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No withdrawal requests yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Rider</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Pay to</th>
                    <th className="px-5 py-3">Requested</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Processed</th>
                    <th className="px-5 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {withdrawals.map((w) => (
                    <tr
                      key={w.id}
                      className="border-b border-slate-100 hover:bg-slate-50 transition"
                    >
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-800">{w.rider.user.fullName}</p>
                        <p className="text-xs text-slate-500">{w.rider.user.email}</p>
                      </td>
                      <td className="px-5 py-4 font-semibold text-[#1A0A5E]">
                        ₦{(w.amount ?? 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        {w.rider.accountNumber ? (
                          <>
                            <p className="font-mono font-semibold text-slate-800">
                              {w.rider.accountNumber}
                            </p>
                            <p className="text-xs">
                              {w.rider.bankName ?? 'Bank not given'} ·{' '}
                              {w.rider.accountName ?? 'Name not given'}
                            </p>
                          </>
                        ) : (
                          <span className="text-xs font-semibold text-red-600">
                            No bank details. Ask the rider to add them.
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-slate-500">
                        {new Date(w.requestedAt).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-bold ${WITHDRAWAL_STATUS_COLORS[w.status] ?? 'bg-slate-100 text-slate-600'}`}
                        >
                          {w.status}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-slate-500">
                        {w.processedAt ? new Date(w.processedAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-5 py-4">
                        {w.status === 'PENDING' ? (
                          busyId === w.id ? (
                            <Loader size={16} className="animate-spin text-slate-400" />
                          ) : (
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => processWithdrawal(w.id, 'MARK_PAID')}
                                title="Mark as Paid (after bank transfer)"
                                className="rounded-lg bg-green-600 p-1.5 text-white hover:bg-green-700"
                              >
                                <CheckCircle size={14} />
                              </button>
                              <button
                                onClick={() => processWithdrawal(w.id, 'REJECT')}
                                title="Reject and refund wallet"
                                className="rounded-lg bg-red-500 p-1.5 text-white hover:bg-red-600"
                              >
                                <XCircle size={14} />
                              </button>
                            </div>
                          )
                        ) : (
                          <span className="text-xs text-slate-400">No actions</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

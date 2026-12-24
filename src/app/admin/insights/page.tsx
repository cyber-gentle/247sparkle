'use client';

import { useEffect, useState } from 'react';
import { Loader } from 'lucide-react';
import { toast } from 'sonner';

type Insights = {
  days: number;
  funnel: Record<string, number>;
  errors: { source: string; label: string; count: number; lastSeen: string }[];
};

const STEPS = [
  ['STARTED', 'Opened the booking page'],
  ['DETAILS', 'Chose items or property'],
  ['REVIEW', 'Reached the review step'],
  ['PAY_PRESSED', 'Pressed “Proceed to Payment”'],
  ['ORDER_PLACED', 'Order created'],
  ['PAID', 'Paid'],
] as const;

export default function AdminInsightsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Insights | null>(null);

  useEffect(() => {
    let current = true;
    fetch(`/api/admin/insights?days=${days}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((next) => current && setData(next))
      .catch(() => current && toast.error('Failed to load insights'));
    return () => {
      current = false;
    };
  }, [days]);

  const most = data ? Math.max(1, ...STEPS.map(([key]) => data.funnel[key] ?? 0)) : 1;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-5xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
              Admin Portal
            </p>
            <h1 className="mt-2 text-3xl font-extrabold text-[#1A0A5E]">Insights</h1>
            <p className="mt-1 text-sm text-slate-600">
              Where customers stop booking, and errors on the site.
            </p>
          </div>
          <select
            aria-label="Period"
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"
          >
            {[7, 30, 90].map((option) => (
              <option key={option} value={option}>
                Last {option} days
              </option>
            ))}
          </select>
        </header>

        {!data ? (
          <div className="flex justify-center py-16">
            <Loader className="animate-spin text-[#1A0A5E]" size={28} />
          </div>
        ) : (
          <>
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="font-bold text-[#1A0A5E]">Booking steps</h2>
              <p className="mt-1 text-xs text-slate-500">
                Counts visits, not people. The first four steps are only counted from the day this
                page was added.
              </p>
              <ol className="mt-4 space-y-3">
                {STEPS.map(([key, label]) => {
                  const value = data.funnel[key] ?? 0;
                  return (
                    <li key={key} className="text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-700">{label}</span>
                        <span className="font-bold text-[#1A0A5E]">{value.toLocaleString()}</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-slate-100">
                        <div
                          className="h-2 rounded-full bg-[#1A0A5E]"
                          style={{ width: `${(value / most) * 100}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="font-bold text-[#1A0A5E]">Errors</h2>
              <p className="mt-1 text-xs text-slate-500">
                Repeats within a minute count once. The full details are in the Render logs.
              </p>
              {data.errors.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No errors recorded.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {data.errors.map((error) => (
                    <li
                      key={`${error.source}-${error.label}`}
                      className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 text-sm"
                    >
                      <span className="min-w-0 break-words text-slate-800">
                        <span className="mr-2 text-xs font-bold uppercase text-slate-500">
                          {error.source}
                        </span>
                        {error.label}
                      </span>
                      <span className="text-xs text-slate-500">
                        {error.count}× · last {new Date(error.lastSeen).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </section>
    </main>
  );
}

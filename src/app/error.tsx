'use client';

import { useEffect } from 'react';
import { reportPageError } from '@/lib/report-event';

/** Shown in place of a page that crashed. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    reportPageError();
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-extrabold text-[#1A0A5E]">Something went wrong</h1>
        <p className="mt-2 text-sm text-slate-600">
          This page could not be shown. Please try again. If you were paying, check your orders
          before paying again.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-5 min-h-11 rounded-xl bg-[#1A0A5E] px-5 text-sm font-bold text-white"
        >
          Try again
        </button>
      </div>
    </main>
  );
}

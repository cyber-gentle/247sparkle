'use client';

import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import IdentityCapture from '@/components/rider/IdentityCapture';

/**
 * The first thing an unverified rider sees after logging in.
 *
 * It renders only after the login response succeeds — the verification status
 * is read with the freshly-set auth cookie, never from the login response
 * itself. That keeps the forgot-password-style enumeration risk out of the
 * picture: nothing here can be observed without a valid session.
 *
 * Dismissible, because a rider must never be trapped on a screen they cannot
 * complete (no camera, bad signal, NIN not to hand). The dashboard keeps a
 * standing prompt in that case.
 */
export default function VerificationPopup() {
  const [state, setState] = useState<'checking' | 'hidden' | 'shown'>('checking');
  const [dismissed, setDismissed] = useState(false);

  const check = useCallback(async () => {
    // Logged-out or non-rider visitors get a 401/403 and nothing is shown.
    try {
      const res = await fetch('/api/rider/verification', { credentials: 'include' });
      if (!res.ok) {
        setState('hidden');
        return;
      }
      const data = await res.json();
      setState(data.verificationStatus === 'VERIFIED' ? 'hidden' : 'shown');
    } catch {
      setState('hidden');
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  if (state !== 'shown' || dismissed) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-popup-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-slate-50 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2
              id="verify-popup-title"
              className="flex items-center gap-2 text-xl font-extrabold text-[#1A0A5E]"
            >
              <ShieldCheck size={22} /> One thing first
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Verify your identity to start taking jobs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Close and verify later"
            className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
          >
            <X size={20} />
          </button>
        </div>

        <IdentityCapture compact />

        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="mt-4 w-full text-center text-xs font-semibold text-slate-500 underline hover:text-slate-700"
        >
          Do this later
        </button>
      </div>
    </div>
  );
}

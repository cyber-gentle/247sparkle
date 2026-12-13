'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Loader,
  RotateCcw,
  Send,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';

type VerificationState = {
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'PENDING_REVIEW' | 'FAILED';
  verificationReason?: string | null;
  faceMatchScore?: number | null;
  lastVerificationAt?: string | null;
  verificationAttempts?: number;
};

type SubmitResult = {
  status?: string;
  reason?: string;
  score?: number;
  fullName?: string;
  error?: string;
  code?: string;
};

const MAX_ATTEMPTS = 2;

/**
 * NIN + live selfie capture.
 *
 * The selfie comes from the camera, not a file picker. A still photo of
 * someone else — the failure mode that makes a static upload pointless —
 * cannot be produced while the camera is open, because the capture is what
 * the camera is looking at right now.
 *
 * Frames are copied to a canvas because a live video element reflected
 * directly into canvas is blank; the exact frame the rider saw is what gets
 * sent.
 */
export default function IdentityCapture({
  onVerified,
  compact = false,
}: {
  onVerified?: () => void;
  compact?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [status, setStatus] = useState<VerificationState | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [nin, setNin] = useState('');
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'live' | 'denied' | 'error'>(
    'idle'
  );
  const [selfie, setSelfie] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/rider/verification', { credentials: 'include' });
      if (res.ok) setStatus(await res.json());
    } catch {
      // A status fetch failure must not block the form; submissions report it.
    } finally {
      setIsLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const startCamera = useCallback(async () => {
    setCameraState('starting');
    setSelfie(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraState('live');
    } catch (error) {
      // NotAllowedError covers both "denied" and "no camera on this device".
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      setCameraState(denied ? 'denied' : 'error');
    }
  }, []);

  const capture = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const width = video.videoWidth || 720;
    const height = video.videoHeight || 720;
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, width, height);

    setSelfie(canvas.toDataURL('image/jpeg', 0.9));
    stopCamera();
    setCameraState('idle');
  }, [stopCamera]);

  const retake = useCallback(() => {
    setSelfie(null);
    setResult(null);
    startCamera();
  }, [startCamera]);

  const submit = useCallback(async () => {
    if (!selfie) return;
    setIsSubmitting(true);
    setResult(null);
    try {
      const res = await fetch('/api/rider/verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ nin, selfie }),
      });
      const data: SubmitResult = await res.json();
      setResult(data);
      if (data.status === 'VERIFIED') {
        onVerified?.();
      }
      // Attempt counts and status changed either way.
      loadStatus();
    } catch {
      setResult({ error: 'Could not reach the server. Check your connection and try again.' });
    } finally {
      setIsSubmitting(false);
    }
  }, [selfie, nin, loadStatus, onVerified]);

  const attemptsUsed = status?.verificationAttempts ?? 0;
  const attemptsLeft = Math.max(0, MAX_ATTEMPTS - attemptsUsed);
  const ninValid = /^\d{11}$/.test(nin);
  const canSubmit = ninValid && !!selfie && !isSubmitting && attemptsLeft > 0;

  // Already verified: nothing to do here.
  if (status?.verificationStatus === 'VERIFIED') {
    return (
      <div className="rounded-2xl border border-green-200 bg-green-50 p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 shrink-0 text-green-600" size={22} />
          <div>
            <p className="font-bold text-green-900">Identity verified</p>
            <p className="mt-1 text-sm text-green-800">
              Your identity has been confirmed. Customers see your NIMC photo when you arrive.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Borderline match, waiting on a human.
  if (status?.verificationStatus === 'PENDING_REVIEW' && !result) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <div className="flex items-start gap-3">
          <ClipboardCheck className="mt-0.5 shrink-0 text-amber-600" size={22} />
          <div>
            <p className="font-bold text-amber-900">Under review</p>
            <p className="mt-1 text-sm text-amber-800">
              Your face match was close but not conclusive
              {status.faceMatchScore != null ? ` (${Math.round(status.faceMatchScore)}%)` : ''}. A
              member of our team will look at it — usually within a day. You do not need to submit
              anything else.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? '' : 'rounded-2xl border border-slate-200 bg-white shadow-sm'}>
      {!compact && (
        <div className="border-b border-slate-100 p-5">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#1A0A5E]">
            <ShieldCheck size={20} /> Verify your identity
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            We check your NIN against the national identity register and match your face to the
            photo on it. It takes about a minute.
          </p>
        </div>
      )}

      <div className={compact ? 'mt-4 space-y-5' : 'space-y-5 p-5'}>
        {/* Step 1 — NIN */}
        <div>
          <label className="text-sm font-semibold text-slate-800" htmlFor="nin">
            1. Your NIN
          </label>
          <input
            id="nin"
            inputMode="numeric"
            autoComplete="off"
            maxLength={11}
            value={nin}
            onChange={(event) => setNin(event.target.value.replace(/\D/g, ''))}
            placeholder="11 digits"
            className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base tracking-widest text-slate-900 outline-none transition focus:border-[#1A0A5E] focus:ring-2 focus:ring-[#1A0A5E]/20"
          />
          {nin.length > 0 && !ninValid && (
            <p className="mt-1 text-xs text-amber-700">A NIN is 11 digits.</p>
          )}
        </div>

        {/* Step 2 — live selfie */}
        <div>
          <p className="text-sm font-semibold text-slate-800">2. Take a live photo</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Face the light, remove caps and glasses, and look straight at the camera.
          </p>

          <div className="relative mx-auto mt-3 aspect-square w-full max-w-[19rem] overflow-hidden rounded-full border-4 border-slate-200 bg-slate-900">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${cameraState === 'live' ? '' : 'hidden'}`}
            />

            {cameraState === 'live' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[74%] w-[58%] rounded-[50%] border-2 border-dashed border-white/70" />
              </div>
            )}

            {selfie && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={selfie} alt="Your captured selfie" className="h-full w-full object-cover" />
            )}

            {!selfie && cameraState !== 'live' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                {cameraState === 'denied' || cameraState === 'error' ? (
                  <>
                    <CameraOff className="text-slate-400" size={28} />
                    <p className="text-xs text-slate-300">
                      {cameraState === 'denied'
                        ? 'Camera access was blocked. Allow it in your browser settings, then try again.'
                        : 'The camera could not start on this device.'}
                    </p>
                  </>
                ) : (
                  <>
                    <Camera className="text-slate-500" size={28} />
                    <p className="text-xs text-slate-400">Camera is off</p>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {cameraState !== 'live' && !selfie && (
              <button
                type="button"
                onClick={startCamera}
                disabled={cameraState === 'starting'}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {cameraState === 'starting' ? (
                  <>
                    <Loader className="animate-spin" size={16} /> Starting camera…
                  </>
                ) : (
                  <>
                    <Camera size={16} /> Turn on camera
                  </>
                )}
              </button>
            )}

            {cameraState === 'live' && (
              <button
                type="button"
                onClick={capture}
                className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white"
              >
                <Camera size={16} /> Capture
              </button>
            )}

            {cameraState === 'live' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[74%] w-[58%] rounded-[50%] border-2 border-dashed border-white/70" />
              </div>
            )}

            {selfie && (
              <button
                type="button"
                onClick={retake}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                <RotateCcw size={16} /> Retake
              </button>
            )}
          </div>

          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Attempts left */}
        {!isLoadingStatus && (
          <p className="text-xs text-slate-500">
            {attemptsLeft > 0
              ? `${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left today.`
              : 'No attempts left today. You can try again after midnight.'}
          </p>
        )}

        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#CC0000] px-4 py-3 font-semibold text-white transition hover:bg-[#a80000] disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {isSubmitting ? (
            <>
              <Loader className="animate-spin" size={18} /> Checking…
            </>
          ) : (
            <>
              <Send size={18} /> Verify my identity
            </>
          )}
        </button>

        <p className="text-[11px] leading-relaxed text-slate-500">
          We keep the result and the official photo; the photo you take is not stored.{' '}
          <Link href="/privacy" className="font-semibold text-[#1A0A5E] underline">
            Privacy notice
          </Link>
        </p>

        {/* Outcome */}
        {result && <OutcomePanel result={result} attemptsLeft={attemptsLeft} />}
      </div>
    </div>
  );
}

function OutcomePanel({ result, attemptsLeft }: { result: SubmitResult; attemptsLeft: number }) {
  if (result.status === 'VERIFIED') {
    return (
      <div className="rounded-xl border border-green-200 bg-green-50 p-4">
        <p className="flex items-center gap-2 font-bold text-green-900">
          <CheckCircle2 size={18} /> Verified
        </p>
        <p className="mt-1 text-sm text-green-800">
          {result.fullName
            ? `Your identity is confirmed, ${result.fullName}.`
            : 'Your identity is confirmed.'}
        </p>
      </div>
    );
  }

  if (result.status === 'PENDING_REVIEW') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="flex items-center gap-2 font-bold text-amber-900">
          <ClipboardCheck size={18} /> Sent for review
        </p>
        <p className="mt-1 text-sm text-amber-800">
          Your face matched at{' '}
          {result.score != null ? `${Math.round(result.score)}%` : 'a borderline score'} — close
          enough that a person should decide, not a threshold. We will look at it shortly. This does
          not count as a failed attempt.
        </p>
      </div>
    );
  }

  // A provider fault is not the rider's failure; word it that way.
  const isOurFault =
    !!result.reason &&
    /not configured|NETWORK|UNAUTHORIZED|WALLET|RATE_LIMITED|HTTP_\d+|UNREADABLE|contact support/i.test(
      result.reason
    );

  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="flex items-center gap-2 font-bold text-red-900">
        <TriangleAlert size={18} /> {isOurFault ? 'We could not run the check' : 'Not matched'}
      </p>
      <p className="mt-1 text-sm text-red-800">{result.error ?? result.reason ?? 'Try again.'}</p>
      {!isOurFault && (
        <p className="mt-2 text-xs text-red-700">
          {attemptsLeft > 0
            ? `Check that the NIN is yours and that your face is clearly lit, then try again. ${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left today.`
            : 'You have used today’s attempts. If this is your NIN, contact support — we can reset it.'}
        </p>
      )}
    </div>
  );
}

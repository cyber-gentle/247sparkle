'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, Loader, RotateCcw, ShieldCheck } from 'lucide-react';

type CameraState = 'idle' | 'starting' | 'live' | 'denied' | 'error';

/**
 * NIN and a live selfie, captured inside the signup form.
 *
 * The rider flow submits for itself because it has an endpoint and a session.
 * A partner signing up has neither, so this component owns only the parts that
 * need a camera and a browser: it collects the NIN and the frame, and hands
 * both to the form through onChange. The form submits everything together, so
 * the verdict and the account are written in one request.
 *
 * The capture is taken from the camera, not a file picker. A still photo of
 * somebody else cannot be produced while the camera is open, which is the
 * whole reason the upload field this replaces was not good enough.
 */
export default function LivenessCapture({
  nin,
  selfie,
  onNinChange,
  onSelfieChange,
  ninError,
  selfieError,
}: {
  nin: string;
  selfie: string | null;
  onNinChange: (value: string) => void;
  onSelfieChange: (value: string | null) => void;
  ninError?: string;
  selfieError?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraState, setCameraState] = useState<CameraState>('idle');

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const startCamera = useCallback(async () => {
    setCameraState('starting');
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
    // The exact frame the partner saw is what gets sent, so the preview and
    // the payload cannot disagree.
    context.drawImage(video, 0, 0, width, height);

    onSelfieChange(canvas.toDataURL('image/jpeg', 0.9));
    stopCamera();
    setCameraState('idle');
  }, [onSelfieChange, stopCamera]);

  const retake = useCallback(() => {
    onSelfieChange(null);
    startCamera();
  }, [onSelfieChange, startCamera]);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5">
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 shrink-0 text-[#1A0A5E]" size={18} />
        <div>
          <p className="text-sm font-bold text-slate-900">Verify the owner</p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            We match a live photo to your NIN so the person applying is the person we approve. This
            happens as you submit — it takes a few seconds.
          </p>
        </div>
      </div>

      {/* Step 1 — NIN */}
      <div className="mt-4">
        <label htmlFor="nin" className="mb-1.5 block text-sm font-semibold text-slate-700">
          National Identity Number (NIN)
        </label>
        <input
          id="nin"
          name="nin"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={11}
          value={nin}
          // Digits only, so a pasted "1234-5678-901" does not fail validation
          // for a reason the partner cannot see.
          onChange={(event) => onNinChange(event.target.value.replace(/\D/g, '').slice(0, 11))}
          placeholder="11 digits"
          aria-invalid={!!ninError}
          aria-describedby={ninError ? 'nin-error' : 'nin-hint'}
          className={`w-full rounded-lg border bg-white px-3 py-3 text-sm tracking-[0.2em] text-slate-900 outline-none transition placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#1A0A5E] focus:ring-4 focus:ring-[#1A0A5E]/10 ${
            ninError ? 'border-red-500' : 'border-slate-300'
          }`}
        />
        {ninError ? (
          <p id="nin-error" className="mt-1.5 text-xs font-medium text-red-600">
            {ninError}
          </p>
        ) : (
          <p id="nin-hint" className="mt-1.5 text-xs text-slate-500">
            We never store your NIN. Only the match result and the name on record.
          </p>
        )}
      </div>

      {/* Step 2 — live selfie */}
      <div className="mt-4">
        <p className="mb-1.5 block text-sm font-semibold text-slate-700">Live photo</p>

        <div className="relative mx-auto aspect-square w-full max-w-[15rem] overflow-hidden rounded-full border-4 border-white bg-slate-900 shadow-inner">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${cameraState === 'live' ? '' : 'invisible'}`}
          />

          {cameraState === 'live' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-[74%] w-[58%] rounded-[50%] border-2 border-dashed border-white/70" />
            </div>
          )}

          {selfie && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={selfie}
              alt="Your captured live photo"
              className="h-full w-full object-cover"
            />
          )}

          {!selfie && cameraState !== 'live' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
              {cameraState === 'denied' || cameraState === 'error' ? (
                <>
                  <CameraOff className="text-slate-400" size={26} />
                  <p className="text-xs text-slate-300">
                    {cameraState === 'denied'
                      ? 'Camera access was blocked. Allow it in your browser settings, then try again.'
                      : 'The camera could not start on this device.'}
                  </p>
                </>
              ) : (
                <>
                  <Camera className="text-slate-500" size={26} />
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
              className="inline-flex items-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#150849] disabled:opacity-60"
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
              className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-700"
            >
              <Camera size={16} /> Capture
            </button>
          )}

          {selfie && (
            <button
              type="button"
              onClick={retake}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <RotateCcw size={16} /> Retake
            </button>
          )}
        </div>

        {selfie && !selfieError && (
          <p className="mt-2 flex items-center justify-center gap-1.5 text-xs font-medium text-green-700">
            <CheckCircle2 size={14} /> Photo captured
          </p>
        )}
        {selfieError && (
          <p className="mt-2 text-center text-xs font-medium text-red-600">{selfieError}</p>
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}

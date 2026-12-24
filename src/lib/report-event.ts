import type { CheckoutStep } from '@/lib/telemetry';

/** Send a count to our own server. Best effort: it must never affect the page. */
function send(body: object): void {
  void fetch('/api/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined);
}

export const reportCheckoutStep = (step: CheckoutStep) => send({ type: 'checkout', step });
export const reportPageError = () => send({ type: 'error', path: window.location.pathname });

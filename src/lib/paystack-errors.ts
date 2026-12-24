/**
 * Paystack has no record of the reference we asked about. Unlike a timeout or
 * an outage, this is an answer: nothing was ever charged or sent under it.
 */
const NOT_FOUND = 'PAYSTACK_NOT_FOUND';

/** Wrap a failed Paystack call, keeping "it does not exist" distinguishable. */
export function paystackError(prefix: string, error: any): Error {
  const status = error?.response?.status;
  const message = error?.response?.data?.message;
  const wrapped = new Error(`${prefix}: ${message || error?.message}`);
  if ((status === 404 || status === 400) && /not found/i.test(message ?? '')) {
    Object.assign(wrapped, { code: NOT_FOUND });
  }
  return wrapped;
}

export function isPaystackNotFound(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: string }).code === NOT_FOUND;
}

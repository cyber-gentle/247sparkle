/**
 * Quotation request statuses.
 *
 * One definition, imported by everything that writes, updates or counts a
 * quotation. The bug this replaces: creation wrote `'NEW'` while the update
 * endpoint accepted only `['new', 'responded', 'converted']`, so an admin
 * could never move a request off NEW — every attempt failed validation with a
 * 400 that looked like a client error.
 */
export const QUOTATION_STATUSES = ['NEW', 'RESPONDED', 'CONVERTED'] as const;

export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const DEFAULT_QUOTATION_STATUS: QuotationStatus = 'NEW';

/**
 * Accepts any casing from a client and returns the canonical value, or null
 * when it is not a status we know. Callers decide how to report the failure.
 */
export function parseQuotationStatus(value: unknown): QuotationStatus | null {
  if (typeof value !== 'string') return null;
  const normalised = value.trim().toUpperCase();
  return (QUOTATION_STATUSES as readonly string[]).includes(normalised)
    ? (normalised as QuotationStatus)
    : null;
}

export function isQuotationStatus(value: string): value is QuotationStatus {
  return (QUOTATION_STATUSES as readonly string[]).includes(value);
}

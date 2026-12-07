/**
 * Commission and revenue-share rates — single source of truth.
 *
 * Rider commission: a flat fee credited to the rider's wallet on delivery
 * completion. Expressed in kobo (₦1 = 100 kobo).
 *
 * Partner share: the fraction of the order total that belongs to the
 * partner. 247Sparkle keeps the remainder as its platform margin.
 */

import { koboToNaira } from '@/lib/money';

/** Rider earns a flat ₦200 per completed delivery. */
export const RIDER_COMMISSION_KOBO = 20_000; // ₦200
export const RIDER_TASK_FEE_NAIRA = koboToNaira(RIDER_COMMISSION_KOBO); // ₦200

/** Partner keeps this fraction of the order total (1.0 = 100%). */
export const PARTNER_REVENUE_SHARE = 0.85;

/**
 * The partner's payout for an order, in kobo. Prefers the immutable kobo total
 * and falls back to the Naira amount for older rows.
 */
export function partnerPayoutFromOrder(totalKobo: number, totalAmount: number): number {
  if (totalKobo > 0) return Math.round(totalKobo * PARTNER_REVENUE_SHARE);
  return Math.round(totalAmount * 100 * PARTNER_REVENUE_SHARE);
}

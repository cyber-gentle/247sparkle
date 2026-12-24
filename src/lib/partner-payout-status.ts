/**
 * When an admin should be offered a "Pay partner" action for a single order.
 *
 * The ledger row (a partner `Commission`) is the only proof of what is owed:
 * it is created at completion with status PENDING and flips to PAID only when
 * a Paystack transfer actually succeeded. So the button appears only while the
 * order is COMPLETED and the earning is still PENDING — never for an order
 * that was never completed, never for one a payout batch is already paying, and
 * never again once money has moved.
 */
export interface PartnerEarningShape {
  partnerId?: string | null;
  amountKobo: number;
  status: string;
  paidAt?: string | null;
  /** Set once the earning belongs to a payout batch, which then pays it. */
  batchId?: string | null;
}

export interface PayableOrderShape {
  status: string;
  commissions?: PartnerEarningShape[] | null;
  /** A refund request nobody has settled puts the payout on hold. */
  cancellation?: { status: string } | null;
}

/** The amount still owed to the partner in kobo, or null when nothing is due. */
export function partnerPayoutDueKobo(order: PayableOrderShape): number | null {
  if (order.status !== 'COMPLETED') return null;
  if (['PENDING', 'APPROVED'].includes(order.cancellation?.status ?? '')) return null;

  const earning = (order.commissions ?? []).find(
    (row) => row.status === 'PENDING' && row.amountKobo > 0 && !row.paidAt && !row.batchId
  );
  return earning ? earning.amountKobo : null;
}

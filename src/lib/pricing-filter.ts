/**
 * Pricing row helpers shared by the public Services page and the homepage
 * services section.
 *
 * The pricing table stores serviceType as 'LAUNDRY' | 'FUMIGATION' (uppercase
 * in the database), and the public API returns it untouched. The services page
 * used to filter on lowercase 'laundry' / 'fumigation' — so the live price
 * tables rendered "No laundry pricing records found" even though 16 active
 * rows existed. These helpers compare case-insensitively so the tables work
 * whatever casing an admin seeds.
 */

export type PricingRowLike = {
  serviceType: string;
  unitPrice: number;
};

export function pricingForService<T extends PricingRowLike>(
  pricing: readonly T[],
  serviceType: 'LAUNDRY' | 'FUMIGATION'
): T[] {
  return pricing.filter((item) => String(item.serviceType).toUpperCase() === serviceType);
}

/** Cheapest active price for a service, or undefined when none exists. */
export function lowestUnitPrice(
  pricing: readonly PricingRowLike[],
  serviceType: 'LAUNDRY' | 'FUMIGATION'
): number | undefined {
  const prices = pricingForService(pricing, serviceType)
    .map((row) => row.unitPrice)
    .filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0);
  return prices.length > 0 ? Math.min(...prices) : undefined;
}

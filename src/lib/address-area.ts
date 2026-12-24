/**
 * The street and town of an address, without what picks out the door.
 *
 * Riders browsing jobs need to know roughly where they are. They get the full
 * address, and the customer's name and phone, once they accept.
 */
const UNIT = /\b(?:flat|apartment|apt|room|suite|unit|block|house|plot|shop|floor|no)\b\.?\s*\S*/gi;

export function addressArea(address: string | null | undefined): string {
  const parts = (address ?? '')
    .split(',')
    .map((part) =>
      part
        .replace(UNIT, ' ')
        // House numbers, unit codes and phone numbers.
        .replace(/\S*\d\S*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((part) => /[a-z]/i.test(part));
  return parts.join(', ') || 'Otukpo';
}

/**
 * When a customer booked their order for, in words.
 *
 * Every screen and email uses this, because the stored values are easy to
 * misread: `scheduledDate` is a plain date held as UTC midnight, `scheduledTime`
 * is the start of a window rather than an appointment, and for a drop-off order
 * the date is when the customer wants the items back.
 */

/** The windows offered at checkout, keyed by the start time that is stored. */
const WINDOWS: Record<string, string> = {
  '09:00': '9:00 AM – 12:00 PM',
  '13:00': '1:00 PM – 4:00 PM',
  '16:00': '4:00 PM – 6:00 PM',
};

export interface BookedOrder {
  serviceType: string;
  pickupOption?: string | null;
  isDropoff?: boolean;
  scheduledDate?: Date | string | null;
  scheduledTime?: string | null;
}

export interface Booking {
  label: 'Pickup' | 'Visit' | 'Wanted back';
  /** For example "Thu, 24 Dec 2026, 9:00 AM – 12:00 PM". */
  when: string;
}

/** Null when no usable date was booked. */
export function describeBooking(order: BookedOrder): Booking | null {
  if (!order.scheduledDate) return null;
  const date = new Date(order.scheduledDate);
  if (Number.isNaN(date.getTime())) return null;

  // Read in UTC, as stored, so the day is right wherever this runs.
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(date);
  const day = `${part({ weekday: 'short' })}, ${date.getUTCDate()} ${part({ month: 'short' })} ${date.getUTCFullYear()}`;
  const time = order.scheduledTime ? (WINDOWS[order.scheduledTime] ?? order.scheduledTime) : null;

  const isDropoff = order.isDropoff ?? order.pickupOption === 'PARTNER_DROPOFF';
  const label = order.serviceType !== 'LAUNDRY' ? 'Visit' : isDropoff ? 'Wanted back' : 'Pickup';

  return { label, when: time ? `${day}, ${time}` : day };
}

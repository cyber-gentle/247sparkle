import { afterEach, describe, expect, it } from 'vitest';
import { describeBooking } from '@/lib/booking-schedule';

const booked = { scheduledDate: '2026-12-24T00:00:00.000Z', scheduledTime: '09:00' };
const zone = process.env.TZ;

describe('describeBooking', () => {
  afterEach(() => {
    process.env.TZ = zone;
  });

  it('shows the whole window the customer chose, not just when it starts', () => {
    expect(describeBooking({ serviceType: 'LAUNDRY', ...booked })).toEqual({
      label: 'Pickup',
      when: 'Thu, 24 Dec 2026, 9:00 AM – 12:00 PM',
    });
  });

  it('says what the date is for', () => {
    expect(describeBooking({ serviceType: 'FUMIGATION', ...booked })?.label).toBe('Visit');
    expect(
      describeBooking({ serviceType: 'LAUNDRY', pickupOption: 'PARTNER_DROPOFF', ...booked })?.label
    ).toBe('Wanted back');
    expect(describeBooking({ serviceType: 'LAUNDRY', isDropoff: true, ...booked })?.label).toBe(
      'Wanted back'
    );
  });

  it.each(['America/Los_Angeles', 'Africa/Lagos', 'Pacific/Auckland'])(
    'names the day that was booked when read in %s',
    (timeZone) => {
      process.env.TZ = timeZone;
      expect(describeBooking({ serviceType: 'LAUNDRY', ...booked })?.when).toContain('24 Dec');
    }
  );

  it('copes with a missing or unfamiliar time, and with no date', () => {
    const order = { serviceType: 'LAUNDRY', scheduledDate: new Date('2026-12-24') };
    expect(describeBooking(order)?.when).toBe('Thu, 24 Dec 2026');
    expect(describeBooking({ ...order, scheduledTime: '10:30' })?.when).toContain('10:30');
    expect(describeBooking({ serviceType: 'LAUNDRY', scheduledDate: null })).toBeNull();
    expect(describeBooking({ serviceType: 'LAUNDRY', scheduledDate: 'soon' })).toBeNull();
  });
});

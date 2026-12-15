import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CustomerOrderProgress from '@/app/customer/orders/CustomerOrderProgress';

describe('customer order progress', () => {
  it('shows current progress and a future delivered step without internal stages', () => {
    const markup = renderToStaticMarkup(
      <CustomerOrderProgress status="IN_CLEANING" serviceType="LAUNDRY" />
    );
    expect(markup).toContain('In progress');
    expect(markup).toContain('Delivered');
    expect(markup).toContain('Order placed');
    expect(markup).toContain('Upcoming');
    expect(markup).toContain('aria-current="step"');
    expect(markup).not.toContain('Rider assigned');
  });
  it('uses the safe progress stage returned by the customer API', () => {
    const markup = renderToStaticMarkup(
      <CustomerOrderProgress
        status="IN_PROGRESS"
        progressStage="ORDER_PLACED"
        serviceType="LAUNDRY"
      />
    );
    expect(markup).toMatch(/aria-current="step"[^>]*>[\s\S]*?Order placed/);
    expect(markup).not.toContain('PAID_UNASSIGNED');
  });
  it('marks order placed as current for a pending order', () => {
    const markup = renderToStaticMarkup(
      <CustomerOrderProgress status="PENDING" serviceType="LAUNDRY" />
    );
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain('Order placed');
    expect(markup).toContain('Upcoming');
  });
  it('shows only delivered for completed laundry', () => {
    const markup = renderToStaticMarkup(
      <CustomerOrderProgress status="COMPLETED" serviceType="LAUNDRY" />
    );
    expect(markup).toContain('Delivered');
    expect(markup).not.toContain('In progress');
    expect(markup).not.toContain('Upcoming');
  });
  it('uses completed rather than delivered for fumigation', () => {
    const markup = renderToStaticMarkup(
      <CustomerOrderProgress status="SCHEDULED" serviceType="FUMIGATION" />
    );
    expect(markup).toContain('Completed');
    expect(markup).not.toContain('Delivered');
  });
  it('does not imply progress when cancelled', () => {
    const markup = renderToStaticMarkup(
      <CustomerOrderProgress status="CANCELLED" serviceType="LAUNDRY" />
    );
    expect(markup).toContain('Cancelled');
    expect(markup).not.toContain('Upcoming');
  });

  describe('for a drop-off order', () => {
    const render = (dropoffStage: string, status = 'IN_PROGRESS') =>
      renderToStaticMarkup(
        <CustomerOrderProgress
          status={status}
          serviceType="LAUNDRY"
          dropoffStage={dropoffStage as never}
        />
      );

    it('shows the four steps the customer actually goes through, and no delivery', () => {
      const markup = render('RECEIVED');

      for (const label of ['Order placed', 'Items received', 'Ready to collect', 'Collected']) {
        expect(markup).toContain(label);
      }
      expect(markup).not.toContain('Delivered');
    });

    it.each([
      ['AWAITING_DROPOFF', 'Order placed'],
      ['RECEIVED', 'Items received'],
      ['READY_TO_COLLECT', 'Ready to collect'],
      ['COLLECTED', 'Collected'],
    ])('puts %s on the %s step', (stage, label) => {
      const markup = render(stage);

      expect(markup).toMatch(new RegExp(`aria-current="step"[^>]*>[\\s\\S]*?${label}`));
    });

    it('keeps the steps after the current one marked as upcoming', () => {
      expect(render('RECEIVED').match(/Upcoming/g)).toHaveLength(2);
      expect(render('COLLECTED')).not.toContain('Upcoming');
    });

    it('still shows a completed drop-off as a journey, not a rider "Delivered" badge', () => {
      const markup = render('COLLECTED', 'DELIVERED');

      expect(markup).toContain('Order progress');
      expect(markup).not.toContain('Delivered');
    });
  });
});

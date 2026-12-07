import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CustomerWelcomeBanner from '@/app/customer-dashboard/components/CustomerWelcomeBanner';
import CustomerKPICards from '@/app/customer-dashboard/components/CustomerKPICards';

describe('customer home summary', () => {
  it('links to booking without promising a price or pickup time', () => {
    const markup = renderToStaticMarkup(<CustomerWelcomeBanner />);
    expect(markup).toContain('href="/customer/new-order"');
    expect(markup).toContain('Book a service');
    expect(markup).not.toContain('₦2,500');
    expect(markup).not.toContain('same-day');
  });
  it('renders real order counts in three summary cards', () => {
    const markup = renderToStaticMarkup(
      <CustomerKPICards totalOrders={5} activeOrders={2} completedOrders={3} />
    );
    expect(markup).toContain('Total orders');
    expect(markup).toContain('In progress');
    expect(markup).toContain('Completed');
    expect(markup).toContain('>5</div>');
    expect(markup).toContain('>2</div>');
    expect(markup).toContain('>3</div>');
  });
});

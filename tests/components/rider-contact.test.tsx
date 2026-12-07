import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import RiderContact from '@/app/customer/orders/RiderContact';

describe('customer rider contact', () => {
  it('shows the assigned rider name and a telephone link', () => {
    const markup = renderToStaticMarkup(
      <RiderContact rider={{ fullName: 'Test Rider', phone: '080 1234 5678' }} />
    );
    expect(markup).toContain('Test Rider');
    expect(markup).toContain('080 1234 5678');
    expect(markup).toContain('href="tel:08012345678"');
    expect(markup).not.toContain('location');
  });
  it('hides the card if no rider is assigned', () => {
    expect(renderToStaticMarkup(<RiderContact rider={null} />)).toBe('');
  });
  it('handles a missing phone number', () => {
    const markup = renderToStaticMarkup(
      <RiderContact rider={{ fullName: 'Test Rider', phone: null }} />
    );
    expect(markup).toContain('Phone number unavailable');
    expect(markup).not.toContain('tel:');
  });
});

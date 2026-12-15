import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lowestUnitPrice, pricingForService, type PricingRowLike } from '@/lib/pricing-filter';

const servicesPage = resolve(process.cwd(), 'src/app/services/page.tsx');

describe('services page visual service cards', () => {
  it('uses the project-owned images for all primary service categories', () => {
    const source = readFileSync(servicesPage, 'utf8');

    expect(source).toContain('/images/bg-image.jpeg');
    expect(source).toContain('/images/home_cleaning__2__.jpeg');
    expect(source).toContain('/images/Office_cleaning.jpeg');
    expect(source).toContain('/images/fumigation-service.jpg');
  });

  it('keeps a lighter image overlay above a separate explanatory content panel and request path', () => {
    const source = readFileSync(servicesPage, 'utf8');

    expect(source).toContain('bg-gradient-to-t from-[#1A0A5E]/45');
    expect(source).toContain('text-slate-600');
    expect(source).toContain('href="/customer/signup"');
  });

  it('plays the supplied ironing video as a muted looping page background while retaining both pricing cards', () => {
    const source = readFileSync(servicesPage, 'utf8');

    expect(source).toContain('autoPlay');
    expect(source).toContain('loop');
    expect(source).toContain('muted');
    expect(source).toContain('playsInline');
    expect(source).toContain('src="/iron/iron.mp4"');
    expect(source).toContain('Laundry Pricing');
    expect(source).toContain('Fumigation Pricing');
    expect(source).not.toContain('controls');
  });

  it('filters the price tables through the shared case-insensitive helper', () => {
    const source = readFileSync(servicesPage, 'utf8');

    expect(source).toContain("pricingForService(pricing, 'LAUNDRY')");
    expect(source).toContain("pricingForService(pricing, 'FUMIGATION')");
    // The old case-sensitive filter emptied the live tables.
    expect(source).not.toContain("serviceType === 'laundry'");
  });
});

describe('pricing-filter helpers', () => {
  // The database stores serviceType uppercase; the page once compared against
  // lowercase and rendered empty price tables on prod.
  const rows: PricingRowLike[] = [
    { serviceType: 'LAUNDRY', unitPrice: 300 },
    { serviceType: 'LAUNDRY', unitPrice: 2000 },
    { serviceType: 'FUMIGATION', unitPrice: 15000 },
    { serviceType: 'fumigation', unitPrice: 9000 },
  ];

  it('matches service types regardless of stored casing', () => {
    expect(pricingForService(rows, 'LAUNDRY')).toHaveLength(2);
    expect(pricingForService(rows, 'FUMIGATION')).toHaveLength(2);
  });

  it('returns the cheapest positive price for a service', () => {
    expect(lowestUnitPrice(rows, 'LAUNDRY')).toBe(300);
    expect(lowestUnitPrice(rows, 'FUMIGATION')).toBe(9000);
  });

  it('returns undefined instead of a fabricated figure when no rows exist', () => {
    expect(lowestUnitPrice([], 'LAUNDRY')).toBeUndefined();
    expect(lowestUnitPrice([{ serviceType: 'LAUNDRY', unitPrice: 0 }], 'LAUNDRY')).toBeUndefined();
  });
});

'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AppImage from '@/components/ui/AppImage';
import { ArrowRight, Shirt, Home, Building2, Bug } from 'lucide-react';
import { lowestUnitPrice } from '@/lib/pricing-filter';

type PricingRow = {
  serviceType: string;
  unitPrice: number;
};

type ServiceDef = {
  id: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  name: string;
  headline: string;
  description: string;
  points: string[];
  image: string;
  imageAlt: string;
  accent: string;
  /** Which live price list to quote a "from" figure from, if any. */
  priceSource?: 'LAUNDRY' | 'FUMIGATION';
  priceUnit?: string;
  priceFallback: string;
  cta: { label: string; href: string };
};

const SERVICES: ServiceDef[] = [
  {
    id: 'service-laundry',
    icon: Shirt,
    name: 'Laundry & Garment Care',
    headline: 'Fresh Clothes. Less Effort.',
    description:
      'Everyday wear, office outfits, Agbada and lace — separated, washed to the care label, ironed and folded. We collect from your door and bring everything back.',
    points: ['Wash, iron & fold', 'Doorstep pickup & delivery', 'Priced per item'],
    image: '/images/bg-image.jpeg',
    imageAlt: 'Modern laundry room with washing machines and clean clothes',
    accent: '#F5C200',
    priceSource: 'LAUNDRY',
    priceUnit: 'per item',
    priceFallback: 'Per-item pricing',
    cta: { label: 'Book Laundry', href: '/customer/signup' },
  },
  {
    id: 'service-home-cleaning',
    icon: Home,
    name: 'Residential Cleaning',
    headline: 'Come Home to a Space That Feels Fresh.',
    description:
      'Bedrooms, kitchen, bathrooms and living areas, cleaned top to bottom. One-time or recurring visits, with the price agreed before we arrive.',
    points: ['Kitchen & bathroom deep clean', 'One-time or recurring', 'Price agreed upfront'],
    image: '/images/home_cleaning__2__.jpeg',
    imageAlt: 'A bathroom being deep cleaned during a residential home cleaning visit',
    accent: '#1A0A5E',
    priceFallback: 'Quoted for your space',
    cta: { label: 'Request a Home Cleaning Quote', href: '/contact?service=home_cleaning#quote' },
  },
  {
    id: 'service-office-cleaning',
    icon: Building2,
    name: 'Office & Commercial Cleaning',
    headline: 'Your Business Deserves a Cleaner Environment.',
    description:
      'We clean before opening or after hours so your team walks into a fresh workplace. One-off visits or scheduled cleaning, quoted for your space.',
    points: ['Scheduled arrangements', 'Before or after hours', 'Custom business quote'],
    image: '/images/Office_cleaning.jpeg',
    imageAlt: 'Office staff cleaning a modern workspace',
    accent: '#CC0000',
    priceFallback: 'Quoted per visit or contract',
    cta: { label: 'Request a Business Quote', href: '/business-solutions#quote' },
  },
  {
    id: 'service-fumigation',
    icon: Bug,
    name: 'Fumigation & Pest Control',
    headline: 'Protect Your Space. Take Control of Pests.',
    description:
      'Residential and commercial pest treatment carried out by our licensed team. Every completed fumigation comes with a certificate you can verify online.',
    points: ['Homes & offices', 'Licensed team', 'Verifiable certificate'],
    image: '/images/fumigation-home.jpg',
    imageAlt: 'Two fumigation technicians in protective coveralls treating a bright living room',
    accent: '#059669',
    priceSource: 'FUMIGATION',
    priceUnit: '',
    priceFallback: 'Priced by property size',
    cta: { label: 'Book Fumigation', href: '/customer/signup' },
  },
];

function formatNaira(value: number): string {
  return `₦${value.toLocaleString('en-NG')}`;
}

/**
 * Prices are read live from the admin-managed price list; nothing here is
 * hardcoded. If the list is unreachable the card shows a wording fallback
 * instead of a figure that could be stale.
 */
export default function ServicesSection() {
  const [pricing, setPricing] = useState<PricingRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/pricing')
      .then((res) => (res.ok ? res.json() : { pricing: [] }))
      .then((data) => {
        if (!cancelled) setPricing(data.pricing ?? []);
      })
      .catch(() => {
        // Fallback wording stays in place; no number is invented.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const lowestPrice = useMemo(() => {
    return {
      LAUNDRY: lowestUnitPrice(pricing, 'LAUNDRY'),
      FUMIGATION: lowestUnitPrice(pricing, 'FUMIGATION'),
    };
  }, [pricing]);

  return (
    <section id="services" className="bg-[#F7F6FB] py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        {/* Header */}
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
            What we do
          </span>
          <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.85rem]">
            Four services. One trusted name.
          </h2>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
            Laundry, home cleaning, office cleaning and fumigation — each with its price agreed
            upfront, one account to book them all, and a team accountable for the result.
          </p>
        </div>

        {/* Services */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:gap-6">
          {SERVICES.map((service) => {
            const Icon = service.icon;
            const fromPrice = service.priceSource ? lowestPrice[service.priceSource] : undefined;
            const priceLabel = fromPrice
              ? `From ${formatNaira(fromPrice)}${service.priceUnit ? ` ${service.priceUnit}` : ''}`
              : service.priceFallback;

            return (
              <article
                key={service.id}
                className="group flex flex-col overflow-hidden rounded-3xl bg-white shadow-[0_18px_50px_rgba(15,23,42,0.08)] ring-1 ring-slate-900/[0.04] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_28px_70px_rgba(26,10,94,0.14)]"
              >
                <div className="relative h-44 overflow-hidden bg-slate-100 sm:h-56">
                  <AppImage
                    src={service.image}
                    alt={service.imageAlt}
                    fill
                    className="object-cover transition-transform duration-700 group-hover:scale-[1.05]"
                    style={{ objectFit: 'cover', objectPosition: 'center' }}
                    sizes="(max-width: 768px) 100vw, 50vw"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0630]/55 via-transparent to-transparent" />
                  {/* The badge sits on the photo, so it needs a shadow to hold against any image. */}
                  <div
                    className="absolute left-4 top-4 flex h-11 w-11 items-center justify-center rounded-2xl shadow-lg ring-2 ring-white/80"
                    style={{ backgroundColor: service.accent }}
                  >
                    <Icon size={20} className="text-white" />
                  </div>
                  <span className="absolute bottom-4 left-4 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-[#1A0A5E] backdrop-blur-sm">
                    {service.headline}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-5 sm:p-6">
                  <h3 className="text-xl font-extrabold tracking-[-0.01em] text-[#1A0A5E]">
                    {service.name}
                  </h3>
                  <p className="mt-2 text-[0.92rem] leading-relaxed text-slate-600">
                    {service.description}
                  </p>

                  <ul className="mt-4 flex flex-wrap gap-1.5">
                    {service.points.map((point) => (
                      <li
                        key={`${service.id}-point-${point}`}
                        className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600"
                      >
                        {point}
                      </li>
                    ))}
                  </ul>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <span className="text-[15px] font-extrabold" style={{ color: service.accent }}>
                      {priceLabel}
                    </span>
                    <Link
                      href={service.cta.href}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A0A5E] px-4 py-2.5 text-[13px] font-bold text-white transition-all hover:bg-[#2D1B8E]"
                    >
                      {service.cta.label}
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <p className="mt-6 text-center text-sm text-slate-500">
          Laundry and fumigation prices are per item or property size and are always shown before
          you pay.{' '}
          <Link
            href="/services#pricing"
            className="font-semibold text-[#1A0A5E] underline underline-offset-2 hover:text-[#CC0000]"
          >
            See the full live price list
          </Link>
          .
        </p>
      </div>
    </section>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Home,
  Shirt,
  ShieldCheck,
  CheckCircle2,
  MessageCircle,
} from 'lucide-react';

import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import AppImage from '@/components/ui/AppImage';
import { SITE } from '@/lib/site';
import { RIDER_TASK_FEE_NAIRA } from '@/lib/commission-rates';
import { pricingForService } from '@/lib/pricing-filter';

type PricingItem = {
  id: string;
  serviceType: string;
  itemName: string;
  unitPrice: number;
  updatedAt: string;
};

type ServiceSection = {
  id: string;
  title: string;
  headline: string;
  label: string;
  description: string;
  points: string[];
  image: string;
  imageAlt: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  cta: { label: string; href: string };
};

const SERVICE_SECTIONS: ServiceSection[] = [
  {
    id: 'laundry',
    title: 'Laundry & Garment Care',
    headline: 'Fresh Clothes. Less Effort.',
    label: 'Laundry care',
    description:
      'Everyday wear, office outfits, Agbada and lace — separated, washed to the care label, ironed and folded. Choose home pickup and a rider collects from your door, or drop off at a partner shop. We bring everything back clean on your chosen date.',
    points: [
      'Wash, iron & fold — priced per item',
      'Home pickup or partner drop-off',
      'White garments washed separately from colours',
      'Delivered back to your door',
    ],
    image: '/images/bg-image.jpeg',
    imageAlt: '247Sparkle laundry room with washing machine, garments, and ironing board',
    icon: Shirt,
    cta: { label: 'Book Laundry', href: '/customer/signup' },
  },
  {
    id: 'home-cleaning',
    title: 'Residential Cleaning',
    headline: 'Come Home to a Space That Feels Fresh.',
    label: 'Residential care',
    description:
      'Bedrooms, kitchen, bathrooms and living areas, cleaned top to bottom. One-time deep cleans or recurring visits — tell us about your space and we will agree the price before any work starts.',
    points: [
      'Kitchen & bathroom deep clean',
      'One-time or recurring visits',
      'Price agreed before the visit',
      'Equipment brought by our team',
    ],
    image: '/images/home_cleaning__2__.jpeg',
    imageAlt: 'Professional cleaning activity inside a home',
    icon: Home,
    cta: { label: 'Request a Home Cleaning Quote', href: '/contact?service=home_cleaning#quote' },
  },
  {
    id: 'office-cleaning',
    title: 'Office & Commercial Cleaning',
    headline: 'Your Business Deserves a Cleaner Environment.',
    label: 'Business spaces',
    description:
      'We clean before your team arrives or after they leave, so the workplace stays presentable and hygienic. One-off visits or scheduled cleaning arrangements, quoted for your space and hours.',
    points: [
      'Before-hours or after-hours cleaning',
      'Scheduled arrangements',
      'Custom quote for your premises',
      'Office fumigation available too',
    ],
    image: '/images/Office_cleaning.jpeg',
    imageAlt: 'Modern office prepared for professional cleaning',
    icon: Building2,
    cta: { label: 'Request a Business Quote', href: '/business-solutions#quote' },
  },
  {
    id: 'fumigation',
    title: 'Fumigation & Pest Control',
    headline: 'Protect Your Space. Take Control of Pests.',
    label: 'Pest control',
    description:
      'Residential and commercial pest treatment carried out by our licensed team. Book online by property size, and when the treatment is complete you receive a certificate you can verify on this website.',
    points: [
      'Homes & offices',
      'Licensed team, professional treatment',
      'Priced by property size',
      'Certificate issued on completion, verifiable online',
    ],
    image: '/images/fumigation-service.jpg',
    imageAlt: 'Professional technician using a handheld sprayer for pest-control service',
    icon: ShieldCheck,
    cta: { label: 'Book Fumigation', href: '/customer/signup' },
  },
];

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(value);
}

export default function ServicesPage() {
  const [pricing, setPricing] = useState<PricingItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadPricing() {
      try {
        const response = await fetch('/api/pricing');
        const data = (await response.json()) as { pricing?: PricingItem[] };
        setPricing(data.pricing ?? []);
      } finally {
        setLoading(false);
      }
    }

    loadPricing();
  }, []);

  // The API returns serviceType in the casing stored in the database
  // ('LAUNDRY', 'FUMIGATION'). pricingForService compares case-insensitively
  // so the tables work whatever casing an admin seeds.
  const laundryPricing = useMemo(() => pricingForService(pricing, 'LAUNDRY'), [pricing]);
  const fumigationPricing = useMemo(() => pricingForService(pricing, 'FUMIGATION'), [pricing]);

  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="relative isolate overflow-hidden bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <div aria-hidden="true" className="absolute inset-0 z-0 overflow-hidden">
          <video
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            className="h-full w-full object-cover opacity-[0.09]"
          >
            <source src="/iron/iron.mp4" type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-slate-50/80" />
        </div>
        <section className="relative z-10 mx-auto w-full max-w-6xl px-6 lg:px-10">
          <div className="relative mb-8 overflow-hidden rounded-3xl bg-[#1A0A5E] p-6 text-white sm:p-10 md:mb-10">
            <div aria-hidden="true" className="absolute inset-y-0 right-0 w-2/5 opacity-30">
              <AppImage
                src="/images/bg-image.jpeg"
                alt=""
                fill
                className="object-cover object-right"
                sizes="(max-width: 768px) 0px, 40vw"
              />
              <div className="absolute inset-0 bg-gradient-to-l from-transparent to-[#1A0A5E]" />
            </div>
            <div className="relative max-w-3xl">
              <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">
                Services
              </p>
              <h1 className="text-3xl font-extrabold md:text-4xl">
                Laundry, cleaning and fumigation in Otukpo
              </h1>
              <p className="mt-3 max-w-3xl text-sm text-white/80">
                Four services, one account. See what each one covers and its live price, then book
                from a single 247Sparkle account.
              </p>
            </div>
          </div>

          {/* Per-service marketing sections */}
          <div className="mb-10 space-y-6 md:mb-14 md:space-y-8">
            {SERVICE_SECTIONS.map((service, index) => {
              const Icon = service.icon;
              const flipped = index % 2 === 1;
              return (
                <article
                  key={service.id}
                  id={service.id}
                  className="scroll-mt-28 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_24px_65px_rgba(15,23,42,0.12)]"
                >
                  <div
                    className={`grid gap-0 md:grid-cols-2 ${flipped ? 'md:[&>*:first-child]:order-2' : ''}`}
                  >
                    <div className="relative h-52 overflow-hidden bg-slate-200 md:h-auto md:min-h-[300px]">
                      <AppImage
                        src={service.image}
                        alt={service.imageAlt}
                        fill
                        className="object-cover"
                        sizes="(max-width: 768px) 100vw, 50vw"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#1A0A5E]/45 via-[#1A0A5E]/10 to-transparent" />
                      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F5C200] via-[#CC0000] to-[#1A0A5E]" />
                      <span className="absolute left-5 top-5 inline-flex items-center gap-2 rounded-full border border-white/35 bg-[#1A0A5E]/50 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.13em] text-white backdrop-blur-sm">
                        <Icon size={15} className="text-[#F5C200]" />
                        {service.label}
                      </span>
                    </div>
                    <div className="flex flex-col justify-center p-6 sm:p-8">
                      <h2 className="text-2xl font-extrabold text-[#1A0A5E]">{service.title}</h2>
                      <p className="mt-1 text-[15px] font-bold text-[#CC0000]">
                        {service.headline}
                      </p>
                      <p className="mt-3 text-sm leading-6 text-slate-600">{service.description}</p>
                      <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {service.points.map((point) => (
                          <li key={point} className="flex items-start gap-2">
                            <CheckCircle2
                              size={15}
                              className="mt-0.5 shrink-0 text-[#F5C200]"
                              aria-hidden="true"
                            />
                            <span className="text-[13.5px] font-medium leading-snug text-slate-700">
                              {point}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-5">
                        <Link
                          href={service.cta.href}
                          className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#CC0000] focus:outline-none focus:ring-2 focus:ring-[#1A0A5E] focus:ring-offset-2"
                        >
                          {service.cta.label}
                          <ArrowUpRight size={16} />
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Live pricing */}
          <div id="pricing" className="scroll-mt-28">
            <div className="mb-5 max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#CC0000]">
                Live price list
              </p>
              <h2 className="mt-1 text-2xl font-extrabold text-[#1A0A5E] md:text-3xl">
                Transparent pricing, updated by our team
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                These are the current rates — the same prices you see in the booking flow. No hidden
                charges are added later.
              </p>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="public-card public-card-accent">
                <div className="public-card-body">
                  <div className="mb-5 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#CC0000]">
                        Laundry & garment care
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-[#1A0A5E]">Laundry Pricing</h2>
                    </div>
                    <span className="public-pill">Per item</span>
                  </div>
                  {loading ? <p className="text-sm text-slate-600">Loading pricing...</p> : null}
                  {!loading && laundryPricing.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      No laundry pricing records found. Please{' '}
                      <Link href="/contact" className="font-semibold underline">
                        contact us
                      </Link>{' '}
                      for a quote.
                    </p>
                  ) : null}
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    {laundryPricing.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-4 py-3 text-sm last:border-b-0"
                      >
                        <span className="font-medium text-slate-700">{row.itemName}</span>
                        <span className="font-bold text-[#CC0000]">
                          {formatCurrency(row.unitPrice)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              <section className="public-card public-card-accent">
                <div className="public-card-body">
                  <div className="mb-5 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#CC0000]">
                        Fumigation & pest control
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-[#1A0A5E]">Fumigation Pricing</h2>
                    </div>
                    <span className="public-pill">By property size</span>
                  </div>
                  {loading ? <p className="text-sm text-slate-600">Loading pricing...</p> : null}
                  {!loading && fumigationPricing.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      No fumigation pricing records found. Please{' '}
                      <Link href="/contact" className="font-semibold underline">
                        contact us
                      </Link>{' '}
                      for a quote.
                    </p>
                  ) : null}
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    {fumigationPricing.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-4 py-3 text-sm last:border-b-0"
                      >
                        <span className="font-medium text-slate-700">{row.itemName}</span>
                        <span className="font-bold text-[#CC0000]">
                          {formatCurrency(row.unitPrice)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              Home cleaning and office cleaning are priced per space — request a quote and we will
              agree a price before any work starts. Office and commercial fumigation requests are
              also handled through the quotation flow.
            </p>
          </div>

          {/* Closing CTA */}
          <div className="mt-12 rounded-3xl bg-[#1A0A5E] p-6 text-center text-white sm:p-10">
            <h2 className="text-2xl font-extrabold md:text-3xl">Not sure which service fits?</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-white/75 md:text-base">
              Tell us what you need and we will point you to the right option — or book straight
              away from your account.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/customer/signup"
                className="inline-flex items-center gap-2 rounded-xl bg-[#F5C200] px-6 py-3 text-sm font-bold text-[#1A0A5E] transition hover:bg-[#E6B000]"
              >
                Book a Service
                <ArrowRight size={16} />
              </Link>
              <a
                href={SITE.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                <MessageCircle size={16} />
                Ask on WhatsApp
              </a>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-500">
            Delivery riders earn ₦{RIDER_TASK_FEE_NAIRA} per completed delivery —{' '}
            <Link href="/become-a-partner" className="font-semibold underline">
              become a partner
            </Link>
            .
          </p>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import BusinessQuoteForm from './BusinessQuoteForm';
import { ArrowRight, Building2, Bug, CheckCircle2, CalendarClock, ShieldCheck } from 'lucide-react';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Business Solutions — Office Cleaning & Commercial Fumigation in Otukpo',
  description:
    'Professional office cleaning, commercial cleaning and fumigation for businesses, property managers and organisations in Otukpo. Request a business cleaning quote.',
  alternates: { canonical: '/business-solutions' },
};

const BUSINESS_SERVICES = [
  {
    icon: Building2,
    title: 'Office & Commercial Cleaning',
    body: 'A clean, presentable workplace makes the right impression on customers and staff. We work before your team arrives or after they leave, so business carries on uninterrupted.',
    points: [
      'One-off deep cleans or scheduled arrangements',
      'Before-hours or after-hours visits',
      'Quoted for your premises and hours',
    ],
  },
  {
    icon: Bug,
    title: 'Office & Commercial Fumigation',
    body: 'Professional pest treatment for offices, shops, warehouses and other commercial premises, carried out by our licensed team. A certificate is issued on completion and can be verified online.',
    points: [
      'Treated around your operating hours',
      'Licensed team, professional treatment',
      'Verifiable completion certificate',
    ],
  },
  {
    icon: CalendarClock,
    title: 'Recurring Cleaning Arrangements',
    body: 'For organisations that need consistency — weekly, monthly or around events. Agree a schedule and a fixed price, and we turn up when we said we would.',
    points: [
      'Agreed schedule and fixed pricing',
      'One point of contact for changes',
      'Details confirmed in writing before we start',
    ],
  },
];

const WHO_WE_SERVE = [
  'Offices & co-working spaces',
  'Shops & retail businesses',
  'Small businesses & startups',
  'Property managers & landlords',
  'Schools, churches & organisations',
  'Hotels, event venues & hospitality',
];

export default function BusinessSolutionsPage() {
  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto w-full max-w-6xl px-6 lg:px-10">
          {/* Hero */}
          <div className="mb-8 overflow-hidden rounded-3xl bg-[#1A0A5E] p-6 text-white sm:p-10 md:mb-10">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">
              Business solutions
            </p>
            <h1 className="max-w-3xl text-3xl font-extrabold leading-tight md:text-4xl">
              A Cleaner Workplace Makes a Better Impression.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/80 md:text-base">
              Professional cleaning support that helps your business maintain a clean, hygienic
              environment — so your team can focus on the work. Request a quote and we will come
              back with a price for your space.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="#quote"
                className="inline-flex items-center gap-2 rounded-xl bg-[#F5C200] px-6 py-3 text-sm font-bold text-[#1A0A5E] transition hover:bg-[#E6B000]"
              >
                Request a Business Cleaning Quote
                <ArrowRight size={16} />
              </a>
              <a
                href={SITE.phoneHref}
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                Call {SITE.phoneDisplay}
              </a>
            </div>
          </div>

          {/* Services for business */}
          <div className="mb-10 grid gap-4 md:grid-cols-3 md:gap-5">
            {BUSINESS_SERVICES.map((service) => {
              const Icon = service.icon;
              return (
                <article key={service.title} className="public-card">
                  <div className="public-card-body h-full">
                    <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#1A0A5E]">
                      <Icon size={20} className="text-[#F5C200]" aria-hidden="true" />
                    </div>
                    <h2 className="text-[16px] font-extrabold leading-snug text-[#1A0A5E]">
                      {service.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{service.body}</p>
                    <ul className="mt-4 space-y-2">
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
                  </div>
                </article>
              );
            })}
          </div>

          {/* Who we serve + how it works */}
          <div className="mb-10 grid gap-4 md:grid-cols-2 md:gap-5">
            <div className="public-card">
              <div className="public-card-body">
                <h2 className="text-xl font-bold text-[#1A0A5E]">Who we work with</h2>
                <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {WHO_WE_SERVE.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2
                        size={15}
                        className="mt-0.5 shrink-0 text-[#F5C200]"
                        aria-hidden="true"
                      />
                      <span className="text-sm font-medium leading-snug text-slate-700">
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="public-card public-card-accent">
              <div className="public-card-body">
                <h2 className="text-xl font-bold text-[#1A0A5E]">How the quote works</h2>
                <ol className="mt-4 space-y-3">
                  {[
                    'Send us your space — type of cleaning or fumigation, size and location.',
                    'We contact you to confirm scope, frequency and a suitable time.',
                    'You get a written price for your space before any work starts.',
                    'We schedule the visit around your operating hours.',
                  ].map((step, index) => (
                    <li key={step} className="flex gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1A0A5E] text-xs font-bold text-white">
                        {index + 1}
                      </span>
                      <span className="text-sm leading-relaxed text-slate-600">{step}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
                  <ShieldCheck
                    size={14}
                    className="mt-0.5 shrink-0 text-[#059669]"
                    aria-hidden="true"
                  />
                  Every fumigation visit ends with a certificate that can be verified online.
                </p>
              </div>
            </div>
          </div>

          {/* Quote form */}
          <div id="quote" className="scroll-mt-28">
            <BusinessQuoteForm />
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            Need home cleaning instead?{' '}
            <Link
              href="/contact?service=home_cleaning#quote"
              className="font-semibold text-[#1A0A5E] underline"
            >
              Request a home cleaning quote
            </Link>
            .
          </p>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

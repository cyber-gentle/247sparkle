import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Bike,
  CheckCircle2,
  Store,
  ArrowRight,
  ClipboardList,
  BadgeCheck,
  Banknote,
} from 'lucide-react';

import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import { RIDER_TASK_FEE_NAIRA, PARTNER_REVENUE_SHARE } from '@/lib/commission-rates';

export const metadata: Metadata = {
  title: 'Become a Partner — Laundry Business Partners & Delivery Riders in Otukpo',
  description:
    'Partner with 247Sparkle in Otukpo: receive paid laundry orders as a laundry business partner, or earn ₦200 per completed trip as a rider. See requirements and earnings.',
  alternates: { canonical: '/become-a-partner' },
};

export default function BecomeAPartnerPage() {
  const partnerShare = Math.round(PARTNER_REVENUE_SHARE * 100);

  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto w-full max-w-6xl px-6 lg:px-10">
          <div className="mb-6 rounded-3xl bg-[#1A0A5E] p-6 text-white md:mb-8 md:p-8">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">
              Partner programme
            </p>
            <h1 className="text-3xl font-extrabold md:text-4xl">
              Grow Your Business With 247Sparkle
            </h1>
            <p className="mt-3 max-w-3xl text-sm text-white/80">
              Two ways to earn with us in Otukpo: bring your laundry business onto the platform, or
              earn as a delivery rider on your own schedule. Every application is reviewed before
              access is activated.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 md:gap-5">
            {/* Laundry business partner */}
            <article className="public-card public-card-hover public-card-accent">
              <div className="public-card-body flex h-full flex-col">
                <div className="mb-5 flex items-start justify-between gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1A0A5E] text-white">
                    <Store size={22} />
                  </div>
                  <span className="public-pill">Laundry business</span>
                </div>
                <h2 className="text-2xl font-bold text-[#1A0A5E]">
                  Grow Your Laundry Business With More Opportunities.
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Receive customer orders that are already booked and paid. You clean the items at
                  your shop, mark the order ready, and our rider handles collection from the
                  customer and delivery back.
                </p>

                <div className="mt-5 rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    How you earn
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700">
                    You keep <span className="font-bold text-[#1A0A5E]">{partnerShare}%</span> of
                    each order total. Payouts are transferred to your Nigerian bank account —
                    end-of-day batches via Paystack.
                  </p>
                </div>

                <div className="mt-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    What you need to apply
                  </p>
                  <ul className="mt-2 space-y-2 text-sm text-slate-700">
                    {[
                      'Business name and CAC registration number (RC / BN)',
                      'Shop address in Otukpo and your opening hours',
                      'Owner’s NIN and a live selfie for identity verification',
                      'Your bank account for payouts',
                    ].map((item) => (
                      <li key={item} className="flex gap-2">
                        <CheckCircle2
                          className="mt-0.5 shrink-0 text-[#F5C200]"
                          size={16}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    Your responsibilities
                  </p>
                  <ul className="mt-2 space-y-2 text-sm text-slate-700">
                    {[
                      'Accept or decline routed orders within the response window',
                      'Wash, iron and fold to the customer’s order and mark it ready for delivery',
                      'Keep your workload status current so orders are routed fairly',
                    ].map((item) => (
                      <li key={item} className="flex gap-2">
                        <CheckCircle2
                          className="mt-0.5 shrink-0 text-[#F5C200]"
                          size={16}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href="/partner/signup"
                  className="mt-7 inline-flex w-fit items-center gap-2 rounded-xl bg-[#1A0A5E] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#120843]"
                >
                  Become a Laundry Partner
                  <ArrowRight size={15} />
                </Link>
              </div>
            </article>

            {/* Rider partner */}
            <article className="public-card public-card-hover public-card-accent">
              <div className="public-card-body flex h-full flex-col">
                <div className="mb-5 flex items-start justify-between gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#CC0000] text-white">
                    <Bike size={22} />
                  </div>
                  <span className="public-pill">Delivery rider</span>
                </div>
                <h2 className="text-2xl font-bold text-[#1A0A5E]">
                  Turn Your Availability Into Earnings.
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Pick up and deliver laundry orders across Otukpo when it suits you. The customer
                  has already paid, so you focus on the delivery — and the earnings land in your
                  wallet when the order is completed.
                </p>

                <div className="mt-5 rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    How you earn
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700">
                    A flat <span className="font-bold text-[#1A0A5E]">₦{RIDER_TASK_FEE_NAIRA}</span>{' '}
                    per completed trip (pickup or return), credited to your rider wallet. Request a
                    withdrawal to your bank account from your rider portal any time.
                  </p>
                </div>

                <div className="mt-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    What you need to apply
                  </p>
                  <ul className="mt-2 space-y-2 text-sm text-slate-700">
                    {[
                      'Your full name, email, phone number and address in Otukpo',
                      'A valid NIN and a live selfie for identity verification',
                      'Your bank account for withdrawals',
                    ].map((item) => (
                      <li key={item} className="flex gap-2">
                        <CheckCircle2
                          className="mt-0.5 shrink-0 text-[#F5C200]"
                          size={16}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    Your responsibilities
                  </p>
                  <ul className="mt-2 space-y-2 text-sm text-slate-700">
                    {[
                      'Set yourself on duty when you are available to take jobs',
                      'Collect and deliver orders at the time booked, and update the job status',
                      'Handle customers’ items with care',
                    ].map((item) => (
                      <li key={item} className="flex gap-2">
                        <CheckCircle2
                          className="mt-0.5 shrink-0 text-[#F5C200]"
                          size={16}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href="/rider/signup"
                  className="mt-7 inline-flex w-fit items-center gap-2 rounded-xl bg-[#CC0000] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#b70000]"
                >
                  Become a Delivery Partner
                  <ArrowRight size={15} />
                </Link>
              </div>
            </article>
          </div>

          {/* How verification works */}
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {[
              {
                icon: ClipboardList,
                title: '1. Apply online',
                body: 'Complete the short application with your details. It takes a few minutes.',
              },
              {
                icon: BadgeCheck,
                title: '2. Verification',
                body: 'We check your NIN against a live selfie, and for laundry businesses your CAC registration. Every application is reviewed before access is activated.',
              },
              {
                icon: Banknote,
                title: '3. Start earning',
                body: 'Once approved, orders start coming in. Partners are paid by bank transfer; riders withdraw from their wallet.',
              },
            ].map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="rounded-2xl border border-slate-200/80 bg-white p-5"
                >
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5C200]">
                    <Icon size={19} className="text-[#1A0A5E]" aria-hidden="true" />
                  </div>
                  <h3 className="text-[15px] font-extrabold text-[#1A0A5E]">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{step.body}</p>
                </div>
              );
            })}
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            One 247Sparkle account per person — if you already have an account, sign in instead of
            applying again.
          </p>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

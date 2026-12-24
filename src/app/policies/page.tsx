import type { Metadata } from 'next';
import Link from 'next/link';
import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import { SITE } from '@/lib/site';
import { FileText, RefreshCcw, ShieldCheck } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Policies — Ordering, Payment & Refund Terms, Privacy',
  description:
    'How ordering works on 247Sparkle, the Payment & Refund Terms, and how customer information is handled.',
  alternates: { canonical: '/policies' },
};

const NAV = [
  { id: 'ordering', label: 'How ordering works' },
  { id: 'payment-refund', label: 'Payment & Refund Terms' },
  { id: 'privacy', label: 'Privacy' },
];

export default function PoliciesPage() {
  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto w-full max-w-4xl px-6 lg:px-10">
          <div className="mb-8 rounded-3xl bg-[#1A0A5E] p-6 text-white sm:p-10 md:mb-10">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">
              Policies
            </p>
            <h1 className="text-3xl font-extrabold leading-tight md:text-4xl">
              Ordering, payment and privacy
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/80 md:text-base">
              Plain-language terms covering how orders work, when refunds apply, and what
              information 247Sparkle holds about you.
            </p>
          </div>

          <nav aria-label="Policy sections" className="mb-8 flex flex-wrap gap-2">
            {NAV.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#1A0A5E] transition hover:border-[#F5C200]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Ordering */}
          <section id="ordering" className="public-card public-card-accent mb-6 scroll-mt-28">
            <div className="public-card-body">
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1A0A5E]">
                  <FileText size={20} className="text-[#F5C200]" aria-hidden="true" />
                </span>
                <h2 className="text-2xl font-extrabold text-[#1A0A5E]">How ordering works</h2>
              </div>
              <div className="space-y-4 text-sm leading-relaxed text-slate-600">
                <p>
                  You place an order from your 247Sparkle customer account. For laundry, you choose
                  your items and quantities from the live price list, then choose home pickup (with
                  a date and time window) or drop-off at a partner shop. For fumigation, you choose
                  the property size and a date and time for the visit. The total is shown before you
                  pay.
                </p>
                <p>
                  Payment is made in full at checkout by card through Paystack. When payment is
                  confirmed, your order is queued: laundry orders are assigned to a verified rider
                  for pickup and to an approved partner shop for cleaning; on-site services are
                  scheduled for a visit by our team.
                </p>
                <p>
                  Home cleaning and office cleaning are priced per space. You request a quote with
                  your property details and the team agrees a price with you before any work is
                  scheduled.
                </p>
                <p>
                  You can follow your order on your order page. Cancellation and refund requests are
                  made from the order page before your items are collected, and a problem with a
                  finished order is reported there too; our team reviews every request and responds
                  on the order.
                </p>
              </div>
            </div>
          </section>

          {/* Payment & Refund Terms — the owner's terms; change only with their approval */}
          <section id="payment-refund" className="public-card public-card-accent mb-6 scroll-mt-28">
            <div className="public-card-body">
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#CC0000]">
                  <RefreshCcw size={20} className="text-white" aria-hidden="true" />
                </span>
                <h2 className="text-2xl font-extrabold text-[#1A0A5E]">
                  Payment &amp; Refund Terms of Service
                </h2>
              </div>

              <ol className="space-y-4 text-sm leading-relaxed text-slate-700">
                <li>
                  <span className="font-bold text-[#1A0A5E]">1. Payment:</span> All service fees
                  must be paid in full through the 247 Sparkle website at the time of placing a
                  service request. Pickup and delivery are included in the price.
                </li>
                <li>
                  <span className="font-bold text-[#1A0A5E]">
                    2. Refund for Unrendered Services:
                  </span>{' '}
                  Where a requested service cannot be rendered due to circumstances beyond 247
                  Sparkle&rsquo;s reasonable control, the applicable service fee shall be refunded
                  within 3–5 working days.
                </li>
                <li>
                  <span className="font-bold text-[#1A0A5E]">3. Cancellation:</span> You can cancel
                  for a full refund until a rider collects your items or a partner shop receives
                  them. After that, there is no refund for cancelling. For cleaning or fumigation at
                  your property, you can cancel for a full refund until the work starts.
                </li>
                <li>
                  <span className="font-bold text-[#1A0A5E]">4. Partially Completed Services:</span>{' '}
                  Where a service has been partially completed and the client chooses not to wait
                  for completion, no refund shall be issued.
                </li>
                <li>
                  <span className="font-bold text-[#1A0A5E]">5. Damaged or Lost Items:</span> Items
                  in our care are covered by our insurance policy, subject to its terms. If
                  something is damaged or lost, report it from your order page once the order is
                  finished, or contact us, and we will handle the claim with you.
                </li>
              </ol>

              <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-600">
                By placing a service request, the client acknowledges and agrees to these Payment
                &amp; Refund Terms.
              </p>

              <p className="mt-4 text-sm leading-relaxed text-slate-500">
                To request a cancellation or refund, open the order in your account and use the
                cancellation form on the order page, or contact us on{' '}
                <a
                  href={SITE.phoneHref}
                  className="font-semibold text-[#1A0A5E] underline underline-offset-2"
                >
                  {SITE.phoneDisplay}
                </a>{' '}
                or{' '}
                <a
                  href={SITE.emailHref}
                  className="font-semibold text-[#1A0A5E] underline underline-offset-2"
                >
                  {SITE.email}
                </a>
                .
              </p>
            </div>
          </section>

          {/* Privacy */}
          <section id="privacy" className="public-card public-card-accent scroll-mt-28">
            <div className="public-card-body">
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#059669]">
                  <ShieldCheck size={20} className="text-white" aria-hidden="true" />
                </span>
                <h2 className="text-2xl font-extrabold text-[#1A0A5E]">Privacy Policy</h2>
              </div>
              <div className="space-y-4 text-sm leading-relaxed text-slate-600">
                <p>
                  This section describes what information 247Sparkle collects when you use the
                  website, why we need it, and how it is handled.
                </p>
                <p>
                  <span className="font-bold text-[#1A0A5E]">What we collect.</span> When you create
                  an account we collect your name, email address and phone number, and we store a
                  hashed version of your password. When you place an order we collect the pickup and
                  delivery addresses, the items or property details you select, and your order and
                  payment history. For identity verification of partner and rider applicants we
                  collect a NIN and a live selfie at signup. Our identity-check provider, Dojah,
                  compares the selfie with the NIN record; we keep the result, not the selfie. A
                  keyed fingerprint of the NIN is stored to prevent duplicate accounts — the NIN
                  itself is never stored, and the fingerprint cannot be used to recover it.
                </p>
                <p>
                  <span className="font-bold text-[#1A0A5E]">How payments work.</span> Card payments
                  are processed by Paystack. 247Sparkle does not receive or store your card details.
                </p>
                <p>
                  <span className="font-bold text-[#1A0A5E]">Who we share it with.</span> Your order
                  details (name, phone, address and order items) are shared only with the rider and
                  partner shop assigned to your order so they can fulfil it. Riders looking for a
                  job see only the street and town until they accept it. Service providers that run
                  the platform — hosting, database, identity checks and transactional email —
                  process data on our behalf.
                </p>
                <p>
                  <span className="font-bold text-[#1A0A5E]">Site usage.</span> We count how many
                  visits reach each booking step, and which pages have errors, to fix problems.
                  These counts do not record who you are and are not shared with anyone.
                </p>
                <p>
                  <span className="font-bold text-[#1A0A5E]">Testimonials.</span> Testimonials
                  submitted on the website are reviewed before they are published. Only the name,
                  area, service and comment you provide are shown.
                </p>
                <p>
                  <span className="font-bold text-[#1A0A5E]">Your choices.</span> You can ask us to
                  correct or delete your account information at any time by contacting us at{' '}
                  <a
                    href={SITE.emailHref}
                    className="font-semibold text-[#1A0A5E] underline underline-offset-2"
                  >
                    {SITE.email}
                  </a>
                  .
                </p>
              </div>
            </div>
          </section>

          <p className="mt-6 text-center text-xs text-slate-500">
            Questions about these policies?{' '}
            <Link href="/contact" className="font-semibold text-[#1A0A5E] underline">
              Contact us
            </Link>
            .
          </p>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

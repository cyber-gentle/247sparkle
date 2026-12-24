import type { Metadata } from 'next';
import Link from 'next/link';
import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import HowItWorksSection from '@/app/homepage/components/HowItWorksSection';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  title: 'How It Works — From Booking to Fresh Laundry at Your Door',
  description:
    'See how 247Sparkle works: book online, choose a pickup window, we collect, clean and deliver back — or schedule an on-site cleaning or fumigation visit in Otukpo.',
  alternates: { canonical: '/how-it-works' },
};

export default function HowItWorksPage() {
  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="min-h-screen bg-white pb-12 pt-20 md:pb-20 md:pt-24">
        <HowItWorksSection />

        {/* What the customer is in control of */}
        <section className="mx-auto w-full max-w-5xl px-6 lg:px-10">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                title: 'You choose the time',
                body: 'Pickup windows are morning (9:00–12:00), afternoon (13:00–16:00) or late afternoon (16:00–18:00). Prefer to drop off yourself? Choose partner drop-off and the date you want your items back, and we will tell you which shop to use.',
              },
              {
                title: 'You see the price first',
                body: 'Laundry is priced per item and fumigation by property size from the live price list. The total is shown before you pay — and nothing is added at the door.',
              },
              {
                title: 'You can follow the order',
                body: 'Your order page shows when your order is in progress and when it is delivered, and who your rider is, with a call button.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-5"
              >
                <h3 className="text-[15px] font-extrabold text-[#1A0A5E]">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 rounded-2xl border border-slate-200/80 bg-white p-5 md:p-6">
            <h3 className="text-[15px] font-extrabold text-[#1A0A5E]">
              What about home cleaning and office cleaning?
            </h3>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
              Cleaning services are priced per space rather than per item. Tell us about the
              property — size, rooms, condition — and we agree a price before any work starts. For
              offices and commercial premises, use the business quote form.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href="/contact?service=home_cleaning#quote"
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A0A5E] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#2D1B8E]"
              >
                Request a home cleaning quote
                <ArrowRight size={15} />
              </Link>
              <Link
                href="/business-solutions#quote"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-[#1A0A5E] transition hover:border-[#F5C200]"
              >
                Request a business quote
              </Link>
            </div>
          </div>
        </section>

        {/* Call to action */}
        <section className="mx-auto mt-10 w-full max-w-4xl px-6 md:mt-14 lg:px-10">
          <div className="relative overflow-hidden rounded-3xl bg-[#1A0A5E] p-6 text-center shadow-xl md:p-10">
            <div
              aria-hidden="true"
              className="absolute left-0 top-0 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/5 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="absolute bottom-0 right-0 h-64 w-64 translate-x-1/3 translate-y-1/3 rounded-full bg-[#CC0000]/20 blur-3xl"
            />

            <div className="relative z-10">
              <h2 className="mb-3 text-2xl font-bold text-white md:mb-4 md:text-3xl">
                Ready for a Cleaner, Easier Routine?
              </h2>
              <p className="mx-auto mb-6 max-w-2xl text-sm text-white/80 md:mb-8 md:text-base">
                Choose your service and let 247Sparkle take care of the rest.
              </p>
              <div className="flex flex-wrap justify-center gap-4">
                <Link
                  href="/customer/signup"
                  className="rounded-xl bg-[#F5C200] px-8 py-3.5 font-bold text-[#1A0A5E] shadow-lg transition hover:-translate-y-1 hover:bg-[#E6B000]"
                >
                  Book Your Service Today
                </Link>
                <a
                  href={SITE.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-8 py-3.5 font-bold text-white transition hover:-translate-y-1 hover:bg-white/20"
                >
                  <MessageCircle size={17} />
                  Ask on WhatsApp
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

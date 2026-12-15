import type { Metadata } from 'next';
import Link from 'next/link';
import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import JsonLdScript from '@/components/JsonLdScript';
import { faqJsonLd } from '@/lib/structured-data';
import { ALL_FAQS, FAQ_GROUPS } from '@/lib/faqs';
import { ArrowRight, Phone, MessageCircle } from 'lucide-react';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  title: 'FAQs — Laundry, Cleaning & Fumigation in Otukpo',
  description:
    'Answers about 247Sparkle pricing, payment, pickup and delivery, cleaning services, refunds, their partner programmes, and more.',
  alternates: { canonical: '/faqs' },
};

export default function FaqsPage() {
  return (
    <>
      <JsonLdScript data={faqJsonLd(ALL_FAQS)} />
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto w-full max-w-4xl px-6 lg:px-10">
          <div className="mb-8 rounded-3xl bg-[#1A0A5E] p-6 text-white sm:p-10 md:mb-10">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">FAQs</p>
            <h1 className="text-3xl font-extrabold leading-tight md:text-4xl">
              Questions, answered
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/80 md:text-base">
              Everything customers ask before booking — pricing, payment, pickup, cleaning and what
              happens if something goes wrong.
            </p>
          </div>

          {FAQ_GROUPS.map((group) => (
            <section key={group.id} className="mb-8">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-[#CC0000]">
                {group.title}
              </h2>
              <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white">
                {group.faqs.map((faq) => (
                  <details key={faq.id} className="group px-5 py-4 sm:px-6 sm:py-5">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-bold text-[#1A0A5E] [&::-webkit-details-marker]:hidden">
                      {faq.question}
                      <span
                        aria-hidden="true"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-300 text-slate-500 transition-transform duration-200 group-open:rotate-45 group-open:border-[#F5C200] group-open:text-[#1A0A5E]"
                      >
                        +
                      </span>
                    </summary>
                    <p className="mt-3 max-w-2xl text-[0.9rem] leading-relaxed text-slate-600">
                      {faq.answer}
                    </p>
                    {faq.link ? (
                      <Link
                        href={faq.link.href}
                        className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-[#1A0A5E] underline decoration-[#F5C200] decoration-2 underline-offset-4 hover:text-[#CC0000]"
                      >
                        {faq.link.label}
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    ) : null}
                  </details>
                ))}
              </div>
            </section>
          ))}

          {/* Still have a question */}
          <div className="rounded-3xl bg-[#1A0A5E] p-6 text-center text-white sm:p-10">
            <h2 className="text-2xl font-extrabold md:text-3xl">Still have a question?</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-white/75 md:text-base">
              Online booking is open 24/7 — and you can reach us by phone or WhatsApp during working
              hours.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <a
                href={SITE.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#F5C200] px-6 py-3 text-sm font-bold text-[#1A0A5E] transition hover:bg-[#E6B000]"
              >
                <MessageCircle size={16} />
                Ask on WhatsApp
              </a>
              <a
                href={SITE.phoneHref}
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                <Phone size={16} />
                Call {SITE.phoneDisplay}
              </a>
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                Contact us
              </Link>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

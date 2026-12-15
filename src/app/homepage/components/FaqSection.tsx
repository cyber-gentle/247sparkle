import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { HOMEPAGE_FAQS } from '@/lib/faqs';

/**
 * Homepage section 8 — FAQs. Native <details>/<summary> so the accordion
 * works without JavaScript and is keyboard-accessible by default. The same
 * questions (with fuller answers) live on /faqs.
 */
export default function FaqSection() {
  return (
    <section id="faq" className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
            Questions, answered
          </span>
          <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.85rem]">
            Before you book
          </h2>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
            The things customers ask us most — pricing, payment, pickup and what happens if
            something goes wrong.
          </p>
        </div>

        <div className="max-w-3xl divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-slate-50/50">
          {HOMEPAGE_FAQS.map((faq) => (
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

        <div className="mt-6">
          <Link
            href="/faqs"
            className="inline-flex items-center gap-2 rounded-xl border-2 border-[#1A0A5E] px-5 py-2.5 text-sm font-bold text-[#1A0A5E] transition-all hover:bg-[#1A0A5E] hover:text-white"
          >
            See all FAQs
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  );
}

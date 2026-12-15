import React from 'react';
import Link from 'next/link';
import { ArrowRight, Phone, MessageCircle } from 'lucide-react';
import { SITE } from '@/lib/site';

/**
 * Homepage section 9 — the final conversion section. Primary action is the
 * booking; phone and WhatsApp stay available for people who prefer to talk
 * first.
 */
export default function FinalCtaSection() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-[#1A0A5E] to-[#2D1B8E] py-16 sm:py-20 lg:py-24">
      {/* Decorative accents kept quiet — the CTA is the subject. */}
      <div
        aria-hidden="true"
        className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#F5C200]/10"
      />
      <div
        aria-hidden="true"
        className="absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-[#CC0000]/10"
      />

      <div className="relative z-10 mx-auto max-w-3xl px-5 text-center sm:px-6">
        <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#F5C200]/30 bg-[#F5C200]/15 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-[#F5C200]">
          Life Gets Busy. We Keep Things Clean.
        </span>
        <h2 className="text-balance text-[1.9rem] font-extrabold leading-[1.12] tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.9rem]">
          Ready for a Cleaner, Easier Routine?
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-[0.98rem] leading-relaxed text-white/80 sm:text-lg">
          Choose your service and let 247Sparkle take care of the rest.
        </p>

        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <Link
            href="/customer/signup"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5C200] px-8 py-4 text-base font-bold text-[#1A0A5E] shadow-gold transition-all duration-150 hover:bg-[#E6B000] active:scale-95"
          >
            Book Your Service Today
            <ArrowRight size={18} />
          </Link>
          <a
            href={SITE.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 px-7 py-4 text-[0.95rem] font-bold text-white transition-all hover:bg-white/10 active:scale-95"
          >
            <MessageCircle size={17} />
            Chat on WhatsApp
          </a>
        </div>

        <div className="mt-6 flex flex-col items-center justify-center gap-2 text-sm text-white/70 sm:flex-row sm:gap-5">
          <a
            href={SITE.phoneHref}
            className="inline-flex items-center gap-2 font-semibold transition-colors hover:text-white"
          >
            <Phone size={15} className="text-[#F5C200]" aria-hidden="true" />
            {SITE.phoneDisplay}
          </a>
          <span className="hidden text-white/30 sm:inline" aria-hidden="true">
            •
          </span>
          <span>Online booking open 24/7</span>
        </div>

        <p className="mt-10 text-sm font-medium text-white/50">{SITE.closingLine}</p>
      </div>
    </section>
  );
}

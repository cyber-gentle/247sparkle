import React from 'react';
import Link from 'next/link';
import { ArrowRight, Sparkles, Shirt } from 'lucide-react';

export default function CustomerWelcomeBanner() {
  return (
    <section
      aria-label="Book a service"
      className="relative isolate overflow-hidden rounded-2xl bg-[#1A0A5E] px-5 py-6 text-white sm:px-7 sm:py-8"
    >
      <div
        aria-hidden="true"
        className="absolute -right-12 -top-20 h-56 w-56 rounded-full border-[28px] border-white/5"
      />
      <div
        aria-hidden="true"
        className="absolute -bottom-20 right-4 h-40 w-40 rounded-full bg-[#F5C200]/10 blur-2xl"
      />
      <div className="relative max-w-md">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5C200]">
          247Sparkle services
        </p>
        <h2 className="mt-2 text-xl font-extrabold leading-tight sm:text-2xl">
          Care for your clothes
          <br className="hidden sm:block" /> and your space
        </h2>
        <p className="mt-2 max-w-[17rem] text-sm text-white/75">
          Book laundry or fumigation when you need it.
        </p>
        <Link
          href="/customer/new-order"
          className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#F5C200] px-5 text-sm font-bold text-[#1A0A5E] hover:bg-[#ffda3f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        >
          Book a service <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div
        aria-hidden="true"
        className="absolute bottom-5 right-5 hidden h-20 w-20 items-center justify-center rounded-3xl border border-white/15 bg-white/10 text-[#F5C200] min-[380px]:flex"
      >
        <Shirt size={38} />
        <Sparkles size={18} className="absolute right-3 top-3" />
      </div>
    </section>
  );
}

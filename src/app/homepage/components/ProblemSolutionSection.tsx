import React from 'react';
import Link from 'next/link';
import { ArrowRight, Clock3, Shirt, Home, Building2, Bug } from 'lucide-react';

/**
 * Homepage section 2 — the customer problem, and how 247Sparkle answers it.
 * Written for the three everyday customer groups: busy individuals, families
 * and offices. The audience-specific messaging lines live here rather than in
 * one generic pitch, so each visitor sees their own situation described.
 */

const AUDIENCES = [
  {
    id: 'busy',
    icon: Clock3,
    label: 'For busy individuals',
    line: 'Spend More Time Living. Leave the Cleaning to Us.',
    detail:
      'Book a pickup in a few minutes, choose your time window, and get on with your day. We collect, clean and return.',
  },
  {
    id: 'families',
    icon: Home,
    label: 'For families & households',
    line: 'More Comfort at Home. Less Work on Your Hands.',
    detail:
      'Laundry, home cleaning and fumigation from one dependable service — so your home stays clean without taking over your week.',
  },
  {
    id: 'businesses',
    icon: Building2,
    label: 'For businesses & offices',
    line: 'A Cleaner Workplace Makes a Better Impression.',
    detail:
      'Scheduled office cleaning and commercial fumigation that fits around your working hours, quoted for your space.',
  },
];

export default function ProblemSolutionSection() {
  return (
    <section className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-14">
          {/* The problem */}
          <div className="lg:col-span-5">
            <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
              Why 247Sparkle exists
            </span>
            <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.6rem]">
              Cleaning Shouldn&apos;t Take Over Your Life.
            </h2>
            <p className="mt-4 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
              Between work, family and everything else, laundry piles up, the house never quite gets
              the deep clean it needs, and pests settle in before anyone has time to deal with them.
              Finding a reliable person to handle it — and trusting them with your clothes, your
              home or your office — is the hard part.
            </p>
            <p className="mt-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
              247Sparkle takes that weight off your hands. You book online, we handle the rest:
              pickup, cleaning and return — or a scheduled visit to your home or office. One
              service, one bill, one team accountable for the result.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <Link
                href="/how-it-works"
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A0A5E] px-5 py-3 text-sm font-bold text-white transition-all hover:bg-[#2D1B8E] active:scale-95"
              >
                See how it works
                <ArrowRight size={16} />
              </Link>
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500">
                <Shirt size={16} className="text-[#F5C200]" aria-hidden="true" />
                Laundry · Cleaning · Fumigation
              </span>
            </div>
          </div>

          {/* The solution — one card per audience */}
          <div className="lg:col-span-7">
            <ul className="grid grid-cols-1 gap-4 sm:gap-5">
              {AUDIENCES.map((audience) => {
                const Icon = audience.icon;
                return (
                  <li
                    key={audience.id}
                    className="group flex gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#F5C200]/70 hover:bg-white hover:shadow-[0_16px_40px_rgba(26,10,94,0.09)] sm:p-6"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1A0A5E] text-white transition-transform duration-300 group-hover:scale-105">
                      <Icon size={20} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
                        {audience.label}
                      </p>
                      <h3 className="mt-1 text-[17px] font-extrabold leading-snug text-[#1A0A5E]">
                        {audience.line}
                      </h3>
                      <p className="mt-1.5 text-[0.875rem] leading-relaxed text-slate-600">
                        {audience.detail}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
              <Bug size={13} className="mt-0.5 shrink-0 text-[#059669]" aria-hidden="true" />
              Run a laundry business or ride deliveries? Our partner programmes are on the{' '}
              <Link
                href="/become-a-partner"
                className="font-semibold text-[#1A0A5E] underline underline-offset-2 hover:text-[#CC0000]"
              >
                partner page
              </Link>
              .
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

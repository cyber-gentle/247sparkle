'use client';

import React from 'react';
import Link from 'next/link';
import AppImage from '@/components/ui/AppImage';
import { SITE } from '@/lib/site';
import {
  ArrowRight,
  ChevronDown,
  Phone,
  ShieldCheck,
  Truck,
  Tag,
  Lock,
  BadgeCheck,
} from 'lucide-react';

// The four promises shown under the hero. Each one is a fact about how the
// service works today — no counts or ratings are displayed until real ones
// exist to show.
const HERO_INDICATORS = [
  { icon: Truck, label: 'Pickup & Delivery' },
  { icon: Tag, label: 'Transparent Pricing' },
  { icon: Lock, label: 'Secure Payments' },
  { icon: BadgeCheck, label: 'Reliable Service' },
];

export default function HeroSection() {
  const scrollToServices = () => {
    const el = document.getElementById('services');
    if (el) el?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden bg-[#0B0630] pt-24 lg:justify-center lg:pt-0">
      {/*
        The photograph is the content: a laundry set with the brand painted on
        the wall behind, cropped to cover and pushed right so the right half
        of the frame keeps the brand and the left half is ours.
      */}
      <div className="absolute inset-0 z-0">
        <AppImage
          src="/images/bg-image.jpeg"
          alt="A bright laundry room with an ironing board, folded towels and washing machines"
          fill
          priority
          /* On a phone the crop is a narrow vertical slice; biasing downward
             lands on the machines and baskets instead of the wall lettering.
             On wide screens pinning to the top keeps the painted sign whole. */
          className="object-cover object-[62%_78%] lg:object-[70%_0%]"
          sizes="100vw"
        />
        {/* Legibility: heavy on the left where the text sits, clearing toward the photograph. */}
        <div className="absolute inset-0 bg-[#0B0630]/20 bg-gradient-to-b from-[#0B0630]/80 via-[#0B0630]/70 to-[#0B0630]/90 lg:bg-gradient-to-r lg:from-[#0B0630]/92 lg:via-[#0B0630]/72 lg:to-[#0B0630]/20" />
      </div>

      {/* Content */}
      <div className="relative z-20 mx-auto w-full max-w-screen-2xl px-5 pb-16 pt-6 sm:px-6 lg:px-10 lg:pb-24">
        {/* Certificate badge: inside the content container so it sits above the
            brand rule instead of being crossed by it. */}
        <div className="pointer-events-none absolute bottom-6 right-10 z-10 hidden lg:block">
          <div className="w-52 rounded-2xl bg-[#F5C200] p-4 shadow-gold">
            <div className="mb-1 flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#1A0A5E]" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#1A0A5E]">
                Verified certificate
              </span>
            </div>
            <p className="text-xs font-semibold leading-snug text-[#1A0A5E]">
              Every completed fumigation comes with a certificate you can verify online.
            </p>
          </div>
        </div>

        <div className="max-w-xl lg:max-w-2xl">
          {/* Label */}
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#F5C200]/40 bg-[#F5C200]/15 px-3.5 py-1.5 backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-[#F5C200]" />
            <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#F5C200] sm:text-[11px] sm:tracking-[0.14em]">
              <span className="sm:hidden">Otukpo · Laundry &amp; Cleaning</span>
              <span className="hidden sm:inline">
                Otukpo&apos;s laundry, cleaning &amp; fumigation service
              </span>
            </span>
          </div>

          {/* Headline */}
          <h1 className="text-balance text-[2.3rem] font-extrabold leading-[1.05] tracking-[-0.02em] text-white sm:text-5xl lg:text-[3.7rem] xl:text-[4.2rem]">
            A Cleaner Life <span className="text-[#F5C200]">Starts Here.</span>
          </h1>

          <p className="mt-4 max-w-lg text-[0.98rem] leading-relaxed text-white/85 sm:text-lg">
            From professional laundry care to spotless homes, organised workplaces and reliable
            fumigation, 247Sparkle makes keeping your environment clean easier.
          </p>

          {/* CTAs */}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/customer/signup"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5C200] px-7 py-3.5 text-[0.95rem] font-bold text-[#1A0A5E] shadow-gold transition-all duration-150 hover:bg-[#E6B000] active:scale-95"
            >
              Book a Service
              <ArrowRight size={18} />
            </Link>
            <Link
              href="/services"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 px-7 py-3.5 text-[0.95rem] font-bold text-white backdrop-blur-sm transition-all duration-150 hover:bg-white/10 active:scale-95"
            >
              Explore Our Services
              <ChevronDown size={18} />
            </Link>
            {/* On phones the header already carries a call button; a third
                stacked control here just delays the proof strip. */}
            <a
              href={SITE.phoneHref}
              className="hidden items-center justify-center gap-2 px-3 py-3 text-[0.95rem] font-semibold text-white/80 transition-colors hover:text-white sm:inline-flex"
            >
              <Phone size={16} className="text-[#F5C200]" />
              {SITE.phoneDisplay}
            </a>
          </div>

          {/* Supporting indicators — a bar rather than loose numbers, so it reads as fact not decoration. */}
          <div className="mt-10 grid max-w-2xl grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md sm:grid-cols-4">
            {HERO_INDICATORS.map((indicator) => {
              const Icon = indicator.icon;
              return (
                <div
                  key={`hero-indicator-${indicator.label}`}
                  className="flex items-center gap-2 bg-[#0B0630]/45 px-3.5 py-3 sm:px-4 sm:py-3.5"
                >
                  <Icon size={15} className="shrink-0 text-[#F5C200]" aria-hidden="true" />
                  <span className="text-[11px] font-semibold leading-tight text-white/85 sm:text-xs">
                    {indicator.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scroll cue */}
      <button
        onClick={scrollToServices}
        className="absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-1 text-white/50 transition-colors hover:text-white lg:flex"
        aria-label="Scroll to services"
      >
        <span className="text-[10px] font-medium uppercase tracking-[0.2em]">Explore</span>
        <ChevronDown size={18} className="animate-bounce" />
      </button>

      {/* A thin brand rule under the hero, so the photo does not collide with the next section. */}
      <div className="relative z-20 h-1 w-full bg-gradient-to-r from-[#F5C200] via-[#CC0000] to-[#1A0A5E]" />
    </section>
  );
}

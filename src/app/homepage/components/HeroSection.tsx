'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import AppImage from '@/components/ui/AppImage';
import { ArrowRight, ChevronDown, Phone, ShieldCheck } from 'lucide-react';

// Claims that are true pre-launch — no fabricated order counts or ratings.
// When real numbers exist, swap them back in here.
const HERO_STATS: { value: number; suffix: string; label: string; decimals?: number }[] = [
  { value: 24, suffix: '/7', label: 'Always Available' },
  { value: 100, suffix: '%', label: 'Insured Items' },
  { value: 100, suffix: '%', label: 'Secure Payments' },
];

function CountUpNumber({
  value,
  suffix = '',
  decimals = 0,
}: {
  value: number;
  suffix?: string;
  decimals?: number;
}) {
  const [displayValue, setDisplayValue] = useState(0);
  const wrapperRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayValue(value);
      return;
    }

    const node = wrapperRef.current;
    if (!node) return;

    let frameId = 0;

    function run() {
      const duration = 1800;
      const start = performance.now();

      function animate(now: number) {
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplayValue(value * eased);

        if (progress < 1) {
          frameId = requestAnimationFrame(animate);
        } else {
          // Land exactly on the figure; easing can leave it a hair short.
          setDisplayValue(value);
        }
      }

      frameId = requestAnimationFrame(animate);
    }

    // Counting on mount means the animation plays behind the page load and is
    // over before anyone looks. Tie it to the strip entering the viewport and
    // let it replay on the way back, so the effect is actually seen.
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          cancelAnimationFrame(frameId);
          setDisplayValue(0);
          run();
        });
      },
      { threshold: 0.4 }
    );

    observer.observe(node);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frameId);
    };
  }, [value]);

  // Never round up mid-count: a stat that reads "21/7" on first paint looks
  // like a typo, which is the opposite of what a proof point should do.
  const formatted =
    decimals > 0
      ? displayValue.toFixed(decimals)
      : Math.floor(displayValue).toLocaleString('en-US');

  return (
    <span ref={wrapperRef} className="tabular-nums" aria-label={`${value}${suffix}`} role="text">
      <span aria-hidden="true">
        {formatted}
        {suffix}
      </span>
    </span>
  );
}

export default function HeroSection() {
  const scrollToHowItWorks = () => {
    const el = document.getElementById('how-it-works');
    if (el) el?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden bg-[#0B0630] pt-24 lg:justify-center lg:pt-0">
      {/*
        The photograph is the content: a laundry set with the brand painted on
        the wall behind. It used to be sized with object-contain on dark navy,
        which letterboxed it and left its own lettering fighting the headline
        on top. Now it is cropped to cover and pushed right, so the right half
        of the frame keeps the brand and the left half is ours.
      */}
      <div className="absolute inset-0 z-0">
        <AppImage
          src="/images/bg-image.jpeg"
          alt="A bright laundry room with a stack of freshly folded towels and professional equipment"
          fill
          priority
          /* On a phone the crop is a narrow vertical slice; centring it puts the
             photo's painted wall lettering directly behind the headline.
             Biasing downward lands on the machines and baskets instead. */
          /* At 1440x900 the photo must be cropped vertically (it renders
             1440x1196). The painted "247" occupies only rows 77-315, so a
             centred crop slices the numerals off the top edge. Pinning to the
             top keeps the whole sign in frame; the horizontal bias only
             matters on narrow screens, where the crop is the other way. */
          className="object-cover object-[62%_78%] lg:object-[70%_0%]"
          sizes="100vw"
        />
        {/* Legibility: heavy on the left where the text sits, clearing toward the photograph. */}
        <div className="absolute inset-0 bg-[#0B0630]/20 bg-gradient-to-b from-[#0B0630]/80 via-[#0B0630]/70 to-[#0B0630]/90 lg:bg-gradient-to-r lg:from-[#0B0630]/92 lg:via-[#0B0630]/72 lg:to-[#0B0630]/20" />
      </div>

      {/* Content */}
      <div className="relative z-20 mx-auto w-full max-w-screen-2xl px-5 pb-16 pt-6 sm:px-6 lg:px-10 lg:pb-24">
        <div className="max-w-xl lg:max-w-2xl">
          {/* Label */}
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#F5C200]/40 bg-[#F5C200]/15 px-3.5 py-1.5 backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-[#F5C200]" />
            <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#F5C200] sm:text-[11px] sm:tracking-[0.14em]">
              <span className="sm:hidden">Otukpo · Laundry &amp; Cleaning</span>
              <span className="hidden sm:inline">
                Otukpo&apos;s on-demand laundry &amp; cleaning
              </span>
            </span>
          </div>

          {/* Headline */}
          <h1 className="text-balance text-[2.15rem] font-extrabold leading-[1.06] tracking-[-0.02em] text-white sm:text-5xl lg:text-[3.6rem] xl:text-[4.1rem]">
            Laundry &amp; cleaning,{' '}
            <span className="text-[#F5C200]">collected, cleaned and returned.</span>
          </h1>

          <p className="mt-4 max-w-lg text-[0.98rem] leading-relaxed text-white/85 sm:text-lg">
            Professional laundry, home cleaning, office cleaning and fumigation — picked up from
            your door and delivered back on time. Pay securely by card, no cash needed.
          </p>

          {/* CTAs */}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/customer/signup"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5C200] px-7 py-3.5 text-[0.95rem] font-bold text-[#1A0A5E] shadow-gold transition-all duration-150 hover:bg-[#E6B000] active:scale-95"
            >
              Book a service
              <ArrowRight size={18} />
            </Link>
            <button
              onClick={scrollToHowItWorks}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 px-7 py-3.5 text-[0.95rem] font-bold text-white backdrop-blur-sm transition-all duration-150 hover:bg-white/10 active:scale-95"
            >
              How it works
              <ChevronDown size={18} />
            </button>
            {/* On phones the header already carries a call button; a third
                stacked control here just delays the proof strip. */}
            <a
              href="tel:09039661885"
              className="hidden items-center justify-center gap-2 px-3 py-3 text-[0.95rem] font-semibold text-white/80 transition-colors hover:text-white sm:inline-flex"
            >
              <Phone size={16} className="text-[#F5C200]" />
              0903 966 1885
            </a>
          </div>
        </div>

        {/* Proof strip — a bar rather than loose numbers, so it reads as fact not decoration. */}
        <div className="mt-10 grid max-w-2xl grid-cols-3 divide-x divide-white/15 rounded-2xl border border-white/15 bg-white/[0.07] backdrop-blur-md">
          {HERO_STATS.map((stat) => (
            <div
              key={`hero-stat-${stat.label}`}
              className="px-4 py-3.5 text-center sm:px-5 sm:py-4"
            >
              <div className="font-mono-nums text-xl font-extrabold text-[#F5C200] sm:text-2xl">
                <CountUpNumber value={stat.value} suffix={stat.suffix} decimals={stat.decimals} />
              </div>
              <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-white/60 sm:text-[11px]">
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-28 right-6 z-10 hidden lg:block">
        <div className="w-52 rounded-2xl bg-[#F5C200] p-4 shadow-gold">
          <div className="mb-1 flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-[#1A0A5E]" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#1A0A5E]">
              Verified certificate
            </span>
          </div>
          <p className="text-xs font-semibold leading-snug text-[#1A0A5E]">
            Every fumigation ends with an official certificate, verifiable online.
          </p>
        </div>
      </div>

      {/* Scroll cue */}
      <button
        onClick={scrollToHowItWorks}
        className="absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-1 text-white/50 transition-colors hover:text-white lg:flex"
        aria-label="Scroll to how it works"
      >
        <span className="text-[10px] font-medium uppercase tracking-[0.2em]">Explore</span>
        <ChevronDown size={18} className="animate-bounce" />
      </button>

      {/* A thin brand rule under the hero, so the photo does not collide with the white section. */}
      <div className="relative z-20 h-1 w-full bg-gradient-to-r from-[#F5C200] via-[#CC0000] to-[#1A0A5E]" />
    </section>
  );
}

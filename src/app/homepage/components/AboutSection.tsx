import React from 'react';
import Link from 'next/link';
import AppImage from '@/components/ui/AppImage';
import { CheckCircle2, Phone, MessageCircle, ArrowRight } from 'lucide-react';
import { SITE } from '@/lib/site';

const ABOUT_POINTS = [
  'Price agreed before work begins — nothing added at the door',
  'Verified partner shops and riders behind every order',
  'Items covered by our insurance policy while in our care',
  'Built and run in Otukpo, for Otukpo',
];

export default function AboutSection() {
  return (
    <section className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-16">
          {/* Image */}
          <div className="relative">
            <div className="relative aspect-[4/3] overflow-hidden rounded-3xl shadow-[0_28px_70px_rgba(26,10,94,0.16)]">
              <AppImage
                src="/images/Home_cleaning.jpeg"
                alt="A 247Sparkle cleaner deep cleaning a bathroom"
                fill
                className="object-cover"
                sizes="(max-width: 1024px) 100vw, 50vw"
              />
            </div>
            {/* Badge sits inside the frame on small screens; hanging off the
                corner it used to clip at the viewport edge. */}
            <div className="absolute -bottom-3 right-3 rounded-2xl bg-[#F5C200] p-3.5 shadow-gold sm:-bottom-5 sm:right-5 sm:p-4">
              <div className="text-center">
                <div className="font-mono-nums text-2xl font-extrabold leading-none text-[#1A0A5E]">
                  247
                </div>
                <div className="mt-1 text-[9px] font-bold uppercase tracking-[0.12em] text-[#1A0A5E]">
                  Book online
                </div>
              </div>
            </div>
          </div>

          {/* Content */}
          <div>
            <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
              Who we are
            </span>
            <h2 className="text-balance text-[1.75rem] font-extrabold leading-[1.15] tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.6rem]">
              A local service built around <span className="text-[#CC0000]">your time.</span>
            </h2>

            <div className="mt-4 space-y-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
              <p>
                247Sparkle is a laundry and cleaning service based in Otukpo. We wash, iron, clean
                and fumigate for households and businesses across town — you book online, we collect
                from your door, and we bring everything back clean and on time.
              </p>
              <p>
                Laundry orders are fulfilled by approved partner shops in our network, each verified
                before it receives a single order: CAC registration checked, owner identity
                confirmed with a NIN match and a live selfie. Riders who collect and deliver your
                items are verified the same way.
              </p>
              <p className="font-medium text-[#1A0A5E]">
                You pay through Paystack, get a receipt for every order, and can follow your order
                from pickup to delivery. Nothing is charged without a price you have already agreed
                to.
              </p>
            </div>

            <ul className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {ABOUT_POINTS.map((point) => (
                <li key={`about-point-${point}`} className="flex items-start gap-2.5">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[#F5C200]" />
                  <span className="text-[0.875rem] font-medium leading-snug text-slate-700">
                    {point}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-7 flex flex-wrap gap-3">
              <a
                href={SITE.phoneHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-6 py-3 text-sm font-bold text-white transition-all hover:bg-[#2D1B8E] active:scale-95"
              >
                <Phone size={16} />
                Call us
              </a>
              <a
                href={SITE.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#25D366] px-6 py-3 text-sm font-bold text-white transition-all hover:bg-[#1da851] active:scale-95"
              >
                <MessageCircle size={16} />
                WhatsApp us
              </a>
              <Link
                href="/about"
                className="inline-flex items-center gap-1.5 px-2 py-3 text-sm font-bold text-[#1A0A5E] underline decoration-[#F5C200] decoration-2 underline-offset-4 transition-colors hover:text-[#CC0000]"
              >
                About 247Sparkle
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

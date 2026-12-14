import React from 'react';
import AppImage from '@/components/ui/AppImage';
import { CheckCircle2, Phone, MessageCircle } from 'lucide-react';

const ABOUT_POINTS = [
  'Consistent quality with attention to every detail',
  'Effective cleaning methods that keep fabrics long-lasting',
  'Trusted by Otukpo families and professionals',
  'Indigenous Nigerian brand built for local needs',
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
                  Always open
                </div>
              </div>
            </div>
          </div>

          {/* Content */}
          <div>
            <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
              About us
            </span>
            <h2 className="text-balance text-[1.75rem] font-extrabold leading-[1.15] tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.6rem]">
              Proudly indigenous. <span className="text-[#CC0000]">Reliably excellent.</span>
            </h2>

            <div className="mt-4 space-y-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
              <p>
                247Sparkle is a proudly indigenous brand delivering reliable, high-quality laundry
                and cleaning tailored to everyday Nigerian life — washing, professional cleaning,
                and convenient pickup and delivery that give you back your time.
              </p>
              <p>
                Our approach is simple: consistent quality, attention to detail, and satisfaction at
                every touchpoint. Whether it&apos;s daily wear, office outfits, or special fabrics,
                every item is handled with care.
              </p>
              <p className="font-medium text-[#1A0A5E]">
                With 247Sparkle you don&apos;t just get a service — you get peace of mind, knowing
                your laundry is in trusted hands.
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

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <a
                href="tel:09039661885"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-6 py-3 text-sm font-bold text-white transition-all hover:bg-[#2D1B8E] active:scale-95"
              >
                <Phone size={16} />
                Call us
              </a>
              <a
                href="https://wa.me/2347052258764"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#25D366] px-6 py-3 text-sm font-bold text-white transition-all hover:bg-[#1da851] active:scale-95"
              >
                <MessageCircle size={16} />
                WhatsApp us
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

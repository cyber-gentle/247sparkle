import React from 'react';
import AppImage from '@/components/ui/AppImage';
import { CheckCircle2, Phone, MessageCircle } from 'lucide-react';

const ABOUT_POINTS = [
  'Fixed price agreed before pickup — no additions after',
  'Washed, ironed and folded by our own trained staff',
  'Insured against damage or loss while in our care',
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
                  Always open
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
              Proudly indigenous. <span className="text-[#CC0000]">Reliably excellent.</span>
            </h2>

            <div className="mt-4 space-y-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
              <p>
                247Sparkle washes, irons and cleans for households and offices across Otukpo. You
                book a pickup, we collect from your door, and we bring everything back clean and
                folded on the date you chose.
              </p>
              <p>
                Every order is washed and sorted by our own staff, not passed to a contractor. We
                handle daily wear, office outfits and delicate fabric the same way: separated,
                washed to the care label, and checked before it goes back in the bag.
              </p>
              <p className="font-medium text-[#1A0A5E]">
                You pay through Paystack and get a receipt for every order. Nothing is charged
                without a price you have already agreed to.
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

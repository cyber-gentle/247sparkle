import React from 'react';
import Link from 'next/link';
import { Store, Bike, ArrowRight, TrendingUp } from 'lucide-react';
import { RIDER_TASK_FEE_NAIRA, PARTNER_REVENUE_SHARE } from '@/lib/commission-rates';

/**
 * Homepage section 7 — business partnerships. Earning figures come from the
 * commission constants the payout system actually uses, so the page cannot
 * drift from what partners and riders really get paid.
 */
export default function PartnerBanner() {
  const partnerSharePercent = Math.round(PARTNER_REVENUE_SHARE * 100);

  return (
    <section id="partner" className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        {/* Main Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1A0A5E] to-[#2D1B8E] p-6 sm:p-10 lg:p-14">
          {/* Background decoration */}
          <div
            aria-hidden="true"
            className="absolute right-0 top-0 h-80 w-80 -translate-y-1/2 translate-x-1/3 rounded-full bg-[#F5C200]/10"
          />
          <div
            aria-hidden="true"
            className="absolute bottom-0 left-20 h-48 w-48 translate-y-1/3 rounded-full bg-[#CC0000]/10"
          />

          <div className="relative z-10 text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#F5C200]/30 bg-[#F5C200]/15 px-4 py-1.5">
              <TrendingUp size={14} className="text-[#F5C200]" aria-hidden="true" />
              <span className="text-xs font-bold uppercase tracking-widest text-[#F5C200]">
                Business partnerships
              </span>
            </div>
            <h2 className="mx-auto max-w-2xl text-balance text-[1.7rem] font-extrabold leading-[1.15] tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.6rem]">
              Grow With <span className="text-[#F5C200]">247Sparkle</span>
            </h2>
            <p className="mx-auto mb-8 mt-3 max-w-xl text-[0.95rem] leading-relaxed text-white/70 sm:mb-10 sm:text-base">
              Two ways to earn with us in Otukpo: bring your laundry business onto the platform, or
              earn as a delivery rider on your own schedule. Every application is reviewed before
              access is activated.
            </p>

            {/* Two Partner Cards */}
            <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
              {/* Laundry Business */}
              <div className="group flex flex-col rounded-2xl border border-white/15 bg-white/[0.08] p-5 text-left backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-white/30 hover:bg-white/[0.12] sm:p-6">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5C200] transition-transform group-hover:scale-110">
                  <Store size={22} className="text-[#1A0A5E]" aria-hidden="true" />
                </div>
                <p className="mb-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#F5C200]">
                  For laundry businesses
                </p>
                <h3 className="mb-2 text-base font-bold text-white md:text-lg">
                  Grow Your Laundry Business With More Opportunities.
                </h3>
                <p className="mb-4 flex-1 text-sm leading-relaxed text-white/60 md:mb-5">
                  Receive customer orders that are already booked and paid, clean them at your shop,
                  and keep {partnerSharePercent}% of each order total. Payouts go to your bank
                  account.
                </p>
                <Link
                  href="/partner/signup"
                  className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#F5C200] px-5 py-2.5 text-sm font-bold text-[#1A0A5E] transition-all hover:bg-[#E6B000] active:scale-95"
                >
                  Become a Laundry Partner
                  <ArrowRight size={15} />
                </Link>
              </div>

              {/* Rider */}
              <div className="group flex flex-col rounded-2xl border border-white/15 bg-white/[0.08] p-5 text-left backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-white/30 hover:bg-white/[0.12] sm:p-6">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#CC0000] transition-transform group-hover:scale-110">
                  <Bike size={22} className="text-white" aria-hidden="true" />
                </div>
                <p className="mb-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#F5C200]">
                  For delivery riders
                </p>
                <h3 className="mb-2 text-base font-bold text-white md:text-lg">
                  Turn Your Availability Into Earnings.
                </h3>
                <p className="mb-4 flex-1 text-sm leading-relaxed text-white/60 md:mb-5">
                  Pick up and deliver laundry orders across Otukpo when it suits you. Earn ₦
                  {RIDER_TASK_FEE_NAIRA} on every completed delivery and withdraw to your bank from
                  your rider portal.
                </p>
                <Link
                  href="/rider/signup"
                  className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#CC0000] px-5 py-2.5 text-sm font-bold text-white transition-all hover:bg-[#AA0000] active:scale-95"
                >
                  Become a Delivery Partner
                  <ArrowRight size={15} />
                </Link>
              </div>
            </div>

            <Link
              href="/become-a-partner"
              className="mt-8 inline-flex items-center gap-1.5 text-sm font-bold text-white/80 underline decoration-[#F5C200] decoration-2 underline-offset-4 transition-colors hover:text-white"
            >
              Compare both partner programmes
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

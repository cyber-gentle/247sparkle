import React from 'react';
import Link from 'next/link';
import { Store, Bike, ArrowRight, TrendingUp } from 'lucide-react';

export default function PartnerBanner() {
  return (
    <section id="partner" className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        {/* Main Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1A0A5E] to-[#2D1B8E] p-6 sm:p-10 lg:p-14">
          {/* Background decoration */}
          <div className="absolute top-0 right-0 w-80 h-80 bg-[#F5C200]/10 rounded-full -translate-y-1/2 translate-x-1/3" />
          <div className="absolute bottom-0 left-20 w-48 h-48 bg-[#CC0000]/10 rounded-full translate-y-1/3" />

          <div className="relative z-10 text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#F5C200]/30 bg-[#F5C200]/15 px-4 py-1.5">
              <TrendingUp size={14} className="text-[#F5C200]" />
              <span className="text-[#F5C200] text-xs font-bold tracking-widest uppercase">
                Join Our Network
              </span>
            </div>
            <h2 className="mx-auto max-w-2xl text-balance text-[1.7rem] font-extrabold leading-[1.15] tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.6rem]">
              Grow your revenue with <span className="text-[#F5C200]">247Sparkle</span>
            </h2>
            <p className="mx-auto mb-8 mt-3 max-w-xl text-[0.95rem] leading-relaxed text-white/70 sm:mb-10 sm:text-base">
              Are you a laundry business or looking to earn as a delivery rider in Otukpo? Join our
              network and take on orders from customers who have already paid.
            </p>

            {/* Two Partner Cards */}
            <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
              {/* Laundry Business */}
              <div className="group flex flex-col rounded-2xl border border-white/15 bg-white/[0.08] p-5 text-left backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-white/30 hover:bg-white/[0.12] sm:p-6">
                <div className="w-12 h-12 rounded-xl bg-[#F5C200] flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <Store size={22} className="text-[#1A0A5E]" />
                </div>
                <h3 className="text-base md:text-lg font-bold text-white mb-2">
                  Register as a Laundry Business
                </h3>
                <p className="text-white/60 text-sm mb-4 md:mb-5 leading-relaxed">
                  Take overflow laundry orders from our platform. Customers are already booked and
                  paid, so you collect, clean and get paid per order.
                </p>
                <Link
                  href="/partner/signup"
                  className="inline-flex items-center gap-2 bg-[#F5C200] text-[#1A0A5E] font-bold px-5 py-2.5 rounded-xl text-sm hover:bg-[#E6B000] active:scale-95 transition-all"
                >
                  Register as Partner
                  <ArrowRight size={15} />
                </Link>
              </div>

              {/* Rider */}
              <div className="group flex flex-col rounded-2xl border border-white/15 bg-white/[0.08] p-5 text-left backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-white/30 hover:bg-white/[0.12] sm:p-6">
                <div className="w-12 h-12 rounded-xl bg-[#CC0000] flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <Bike size={22} className="text-white" />
                </div>
                <h3 className="text-base md:text-lg font-bold text-white mb-2">
                  Register as a Rider
                </h3>
                <p className="text-white/60 text-sm mb-4 md:mb-5 leading-relaxed">
                  Earn money on your own schedule. Pick up and deliver laundry orders across Otukpo.
                  Earn ₦200 on every completed delivery.
                </p>
                <Link
                  href="/rider/signup"
                  className="inline-flex items-center gap-2 bg-[#CC0000] text-white font-bold px-5 py-2.5 rounded-xl text-sm hover:bg-[#AA0000] active:scale-95 transition-all"
                >
                  Register as Rider
                  <ArrowRight size={15} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

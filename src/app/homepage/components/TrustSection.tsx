import React from 'react';
import { Shield, Truck, Lock, Phone, Clock, Award } from 'lucide-react';

const TRUST_ITEMS = [
  {
    id: 'trust-licensed',
    icon: Award,
    title: 'Licensed & Certified',
    description: 'All our cleaners and fumigation teams are licensed, trained, and certified.',
  },
  {
    id: 'trust-pickup',
    icon: Truck,
    title: 'Pickup & Delivery',
    description: 'We come to you — free pickup and doorstep delivery on all laundry orders.',
  },
  {
    id: 'trust-insured',
    icon: Shield,
    title: 'Insured Items',
    description:
      'Every item in our care is insured against damage or loss. Report it and we open a claim.',
  },
  {
    id: 'trust-availability',
    icon: Phone,
    title: '24/7 Availability',
    description: 'Book, call, or WhatsApp us any time — day or night, 7 days a week.',
  },
  {
    id: 'trust-time',
    icon: Clock,
    title: 'On Time',
    description:
      "We deliver on the date and time you booked. If we can't, we tell you before the deadline, not after.",
  },
  {
    id: 'trust-secure',
    icon: Lock,
    title: 'Secure Payments',
    description:
      "Pay safely via Paystack — Nigeria's most trusted payment gateway. No cash required.",
  },
];

export default function TrustSection() {
  return (
    <section className="bg-[#12073F] py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        {/* Header */}
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#F5C200]">
            What you are guaranteed
          </span>
          <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.85rem]">
            The 247Sparkle difference
          </h2>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-white/70 sm:text-base">
            What you get on every order: a fixed price before we start, a receipt, a named rider you
            can call, and insurance on everything we carry.
          </p>
        </div>

        {/* Trust Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {TRUST_ITEMS?.map((item) => {
            const Icon = item?.icon;
            return (
              <div
                key={item?.id}
                className="group flex gap-4 rounded-2xl border border-white/10 bg-white/[0.06] p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#F5C200]/40 hover:bg-white/[0.09]"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F5C200] transition-transform duration-300 group-hover:scale-105">
                  <Icon size={20} className="text-[#1A0A5E]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold leading-snug text-white">{item?.title}</h3>
                  <p className="mt-1 text-[0.875rem] leading-relaxed text-white/65">
                    {item?.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

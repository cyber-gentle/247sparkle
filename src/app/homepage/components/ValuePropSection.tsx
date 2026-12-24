import React from 'react';
import Link from 'next/link';
import {
  Layers,
  Truck,
  ReceiptText,
  Lock,
  ShieldCheck,
  BadgeCheck,
  ArrowRight,
} from 'lucide-react';

/**
 * Homepage section 4 — the value proposition. Each card states something the
 * platform actually does; nothing here is a superlative or an unverifiable
 * guarantee. Insurance wording reflects the policy the business holds:
 * items in our care are covered, and claims are handled directly.
 */

const VALUE_ITEMS = [
  {
    id: 'value-one-brand',
    icon: Layers,
    title: 'Four services, one account',
    description:
      'Laundry, home cleaning, office cleaning and fumigation under one brand — one account, one order history, one team to call.',
  },
  {
    id: 'value-pickup',
    icon: Truck,
    title: 'Doorstep pickup & delivery',
    description:
      'We collect laundry from your door and bring it back folded. You choose the pickup date and a morning, afternoon or late-afternoon window.',
  },
  {
    id: 'value-pricing',
    icon: ReceiptText,
    title: 'Transparent pricing',
    description:
      'Laundry and fumigation prices are published per item and per property size before you book. The price you see at checkout is the price you pay — nothing is added at the door.',
  },
  {
    id: 'value-payment',
    icon: Lock,
    title: 'Secure online payments',
    description:
      'Pay by card through Paystack at checkout. Every order gets a receipt, and you never hand cash to a rider.',
  },
  {
    id: 'value-insured',
    icon: ShieldCheck,
    title: 'Items covered in our care',
    description:
      'Items in our care are covered by our insurance policy, subject to its terms. If something is damaged or lost, tell us and we will handle the claim with you.',
  },
  {
    id: 'value-verified',
    icon: BadgeCheck,
    title: 'A verified service network',
    description:
      'Laundry is fulfilled by CAC-registered partner shops whose owners pass NIN and live-selfie verification. Riders are verified the same way, and every fumigation certificate can be checked online.',
  },
];

export default function ValuePropSection() {
  return (
    <section className="bg-[#12073F] py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        {/* Header */}
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#F5C200]">
            Why choose 247Sparkle
          </span>
          <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-white sm:text-4xl lg:text-[2.85rem]">
            More Than Cleaning. It&apos;s Convenience You Can Count On.
          </h2>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-white/70 sm:text-base">
            Anyone can wash clothes. The difference is everything around it — how easy it is to
            book, what you pay, who touches your things, and knowing exactly where your order is.
          </p>
        </div>

        {/* Value grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {VALUE_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.id}
                className="group flex gap-4 rounded-2xl border border-white/10 bg-white/[0.06] p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#F5C200]/40 hover:bg-white/[0.09]"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F5C200] transition-transform duration-300 group-hover:scale-105">
                  <Icon size={20} className="text-[#1A0A5E]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold leading-snug text-white">{item.title}</h3>
                  <p className="mt-1 text-[0.875rem] leading-relaxed text-white/65">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-8">
          <Link
            href="/why-choose-us"
            className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-5 py-2.5 text-sm font-bold text-white transition-all hover:border-[#F5C200]/70 hover:bg-white/10"
          >
            See what makes 247Sparkle different
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  );
}

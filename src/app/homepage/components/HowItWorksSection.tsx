import React from 'react';
import {
  PackageSearch,
  CalendarCheck,
  Truck,
  Sparkles,
  CreditCard,
  CheckCircle,
} from 'lucide-react';

const STEPS = [
  {
    id: 'step-choose',
    number: '01',
    icon: PackageSearch,
    title: 'Choose your service',
    description:
      'Select from Laundry, Home Cleaning, Office Cleaning, or Fumigation. Pick your items, quantities, and preferences.',
    accent: '#F5C200',
  },
  {
    id: 'step-schedule',
    number: '02',
    icon: CalendarCheck,
    title: 'Schedule a pickup',
    description:
      'Choose a convenient pickup time from your address. We offer flexible scheduling to fit your busy lifestyle.',
    accent: '#1A0A5E',
  },
  {
    id: 'step-delivery',
    number: '03',
    icon: Truck,
    title: 'We collect your items',
    description:
      'Our professional rider picks up your items right from your door, at the time window you choose.',
    accent: '#CC0000',
  },
  {
    id: 'step-process',
    number: '04',
    icon: Sparkles,
    title: 'Professional processing',
    description:
      'Your items are handled with care using industry-leading equipment and eco-friendly products. Quality guaranteed.',
    accent: '#059669',
  },
  {
    id: 'step-payment',
    number: '05',
    icon: CreditCard,
    title: 'Secure payment',
    description:
      'Pay safely via Paystack. We send you an invoice before delivery. No surprises, no hidden charges.',
    accent: '#F5C200',
  },
  {
    id: 'step-delivery-done',
    number: '06',
    icon: CheckCircle,
    title: 'Fresh delivery',
    description:
      'Your perfectly cleaned, folded items arrive at your door on time, every time. Sit back and enjoy the convenience.',
    accent: '#1A0A5E',
  },
];

/**
 * Six steps, not three. At xl the old layout forced all six into one row of
 * 200px cards with a decorative connector behind them; three across two rows
 * gives each step a readable measure.
 */
export default function HowItWorksSection() {
  return (
    <section id="how-it-works" className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
            Simple process
          </span>
          <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.85rem]">
            How 247Sparkle works
          </h2>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
            Six steps from booking to fresh laundry on your doorstep — and we handle four of them.
          </p>
        </div>

        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <li
                key={step.id}
                className="group relative flex gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#F5C200]/70 hover:shadow-[0_18px_40px_rgba(26,10,94,0.10)]"
              >
                {/* The number is the wayfinding; the icon is the subject. */}
                <div className="shrink-0">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-105"
                    style={{ backgroundColor: step.accent }}
                  >
                    <Icon size={22} className="text-white" />
                  </div>
                </div>

                <div className="min-w-0">
                  <span className="font-mono-nums text-[11px] font-bold tracking-[0.18em] text-slate-400">
                    STEP {step.number}
                  </span>
                  <h3 className="mt-0.5 text-[15.5px] font-bold leading-snug text-[#1A0A5E]">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-[0.875rem] leading-relaxed text-slate-600">
                    {step.description}
                  </p>
                </div>

                {/* Connector: a quiet line between rows, hidden when it would cross a gap. */}
                {index < STEPS.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute -bottom-2 left-[2.9rem] hidden h-2 w-px bg-slate-300 sm:block lg:hidden"
                  />
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

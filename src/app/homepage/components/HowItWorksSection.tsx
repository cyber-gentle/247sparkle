import React from 'react';
import {
  PackageSearch,
  CalendarCheck,
  Truck,
  WashingMachine,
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
      'Pick Laundry, Home Cleaning, Office Cleaning or Fumigation from your account. For laundry, choose your items and quantities from the live price list.',
    accent: '#F5C200',
  },
  {
    id: 'step-schedule',
    number: '02',
    icon: CalendarCheck,
    title: 'Schedule pickup or a visit',
    description:
      'For laundry, choose home pickup with a date and time window — or drop off at a partner shop. For fumigation, choose the date and time for the visit.',
    accent: '#1A0A5E',
  },
  {
    id: 'step-delivery',
    number: '03',
    icon: Truck,
    title: 'We collect your items',
    description:
      'A verified dispatch rider collects your laundry from your door at the time you booked. You can see who your rider is and call them from your order page.',
    accent: '#CC0000',
  },
  {
    id: 'step-process',
    number: '04',
    icon: WashingMachine,
    title: 'Cleaning and processing',
    description:
      'An approved partner shop washes, dries, irons and folds every item, checking each piece as it is bagged. On-site services are carried out by our team at your property.',
    accent: '#059669',
  },
  {
    id: 'step-payment',
    number: '05',
    icon: CreditCard,
    title: 'Secure payment',
    description:
      'Pay by card through Paystack at checkout and keep the receipt. The price is agreed before we begin — there is nothing to pay at the door.',
    accent: '#F5C200',
  },
  {
    id: 'step-delivery-done',
    number: '06',
    icon: CheckCircle,
    title: 'Fresh delivery',
    description:
      'We bring everything back clean and folded on the delivery date on your order. Completed fumigations get a certificate you can verify online.',
    accent: '#1A0A5E',
  },
];

/**
 * Six steps, not three. Three across two rows gives each step a readable
 * measure. Used on the homepage and again on /how-it-works.
 */
export default function HowItWorksSection() {
  return (
    <section id="how-it-works" className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
            Booking to delivery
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

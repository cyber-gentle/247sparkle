import type { Metadata } from 'next';
import Link from 'next/link';
import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import {
  ArrowRight,
  BadgeCheck,
  ClipboardCheck,
  CreditCard,
  Headset,
  Layers,
  Lock,
  ReceiptText,
  ShieldCheck,
  Truck,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Why Choose 247Sparkle — Convenient, Verified Cleaning in Otukpo',
  description:
    'What makes 247Sparkle different: transparent pricing, secure payments, verified partner shops and riders, insured items, and four cleaning services under one account.',
  alternates: { canonical: '/why-choose-us' },
};

const DIFFERENTIATORS = [
  {
    icon: Layers,
    title: 'Four services, one trusted name',
    body: 'Most providers do one thing. 247Sparkle handles laundry, home cleaning, office cleaning and fumigation — one account, one order history, one team answerable for the result. You are not juggling three different vendors for one clean home.',
  },
  {
    icon: Truck,
    title: 'Convenient from start to finish',
    body: 'Book in minutes from your phone. Choose a pickup date and one of three time windows, and a rider comes to your door. When the work is done we bring everything back, folded — or deliver your fumigation certificate online.',
  },
  {
    icon: ReceiptText,
    title: 'Transparent pricing, agreed upfront',
    body: 'Laundry is priced per item and fumigation by property size, with the live price list published on the Services page. Cleaning is quoted per space before any work starts. The price you agree is the price you pay — there is nothing to add at the door.',
  },
  {
    icon: Lock,
    title: 'Secure online payments',
    body: 'Pay by card through Paystack at checkout. Every order produces a receipt, and no rider ever asks you for cash. If a payment needs to be refunded, it goes back the same way it came.',
  },
  {
    icon: ShieldCheck,
    title: 'Your items are covered',
    body: 'Items in our care are covered by our insurance policy. If something is damaged or lost, tell us and we will put it right.',
  },
  {
    icon: BadgeCheck,
    title: 'A verified service network',
    body: 'Laundry is fulfilled by CAC-registered partner shops. Every shop owner passes a NIN identity match and a live selfie check before the shop receives orders. Riders go through the same identity checks. Every fumigation certificate can be verified on this website.',
  },
  {
    icon: ClipboardCheck,
    title: 'You can see where your order is',
    body: 'Your order page tracks each stage — rider assigned, picked up, in cleaning, out for delivery, completed — and shows your rider’s name with a call button. No wondering where your clothes are.',
  },
  {
    icon: Headset,
    title: 'Local, and reachable',
    body: '247Sparkle is built and run in Otukpo, for Otukpo. Online booking is open 24/7, and you can reach us by phone or WhatsApp during working hours — we know the town because we live here.',
  },
  {
    icon: CreditCard,
    title: 'One account for every service',
    body: 'One person, one account, whatever you use 247Sparkle for — booking cleaning today and applying as a partner tomorrow. Saved addresses, past orders and receipts all stay in one place.',
  },
];

export default function WhyChooseUsPage() {
  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto w-full max-w-6xl px-6 lg:px-10">
          <div className="mb-8 rounded-3xl bg-[#1A0A5E] p-6 text-white sm:p-10 md:mb-10">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">
              Why choose us
            </p>
            <h1 className="max-w-3xl text-3xl font-extrabold leading-tight md:text-4xl">
              More Than Cleaning. It&apos;s Convenience You Can Count On.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/80 md:text-base">
              Anyone can wash clothes. The difference is everything around it — how easy it is to
              book, what you pay, who handles your things, and knowing your order is safe.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
            {DIFFERENTIATORS.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="public-card public-card-hover">
                  <div className="public-card-body h-full">
                    <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#F5C200]">
                      <Icon size={20} className="text-[#1A0A5E]" aria-hidden="true" />
                    </div>
                    <h2 className="text-[16px] font-extrabold leading-snug text-[#1A0A5E]">
                      {item.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.body}</p>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-10 rounded-3xl bg-[#1A0A5E] p-6 text-center text-white sm:p-10">
            <h2 className="text-2xl font-extrabold md:text-3xl">
              Ready for a Cleaner, Easier Routine?
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-white/75 md:text-base">
              Choose your service and let 247Sparkle take care of the rest.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/customer/signup"
                className="inline-flex items-center gap-2 rounded-xl bg-[#F5C200] px-6 py-3 text-sm font-bold text-[#1A0A5E] transition hover:bg-[#E6B000]"
              >
                Book Your Service Today
                <ArrowRight size={16} />
              </Link>
              <Link
                href="/services"
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                Explore Our Services
              </Link>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

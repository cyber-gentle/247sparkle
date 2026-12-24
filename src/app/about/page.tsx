import type { Metadata } from 'next';
import Link from 'next/link';
import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import AppImage from '@/components/ui/AppImage';
import { ArrowRight, CheckCircle2, MessageCircle, Phone } from 'lucide-react';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  title: 'About 247Sparkle — A Local Laundry & Cleaning Service in Otukpo',
  description:
    '247Sparkle is a laundry, home cleaning, office cleaning and fumigation service built and run in Otukpo, Benue State. Life Gets Busy. We Keep Things Clean.',
  alternates: { canonical: '/about' },
};

const PRINCIPLES = [
  {
    title: 'The price is agreed first',
    body: 'Laundry and fumigation are priced from a live price list before you book; cleaning is quoted per space before any work starts. Nothing is added at the door.',
  },
  {
    title: 'The people handling your things are verified',
    body: 'Partner shop owners pass a CAC business check, a NIN identity match and a live selfie check. Riders pass the same identity checks. A shop or rider that fails verification never receives an order.',
  },
  {
    title: 'You get proof',
    body: 'A receipt for every payment, an order page you can check at any time, and a fumigation certificate that can be verified online.',
  },
  {
    title: 'Local by design',
    body: 'Built and run in Otukpo, for Otukpo. The partner shops and riders in our network live and work here too.',
  },
];

export default function AboutPage() {
  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto w-full max-w-6xl px-6 lg:px-10">
          {/* Hero */}
          <div className="mb-8 rounded-3xl bg-[#1A0A5E] p-6 text-white sm:p-10 md:mb-10">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#F5C200]">
              About us
            </p>
            <h1 className="max-w-3xl text-3xl font-extrabold leading-tight md:text-4xl">
              {SITE.tagline}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/80 md:text-base">
              247Sparkle is a laundry, cleaning and fumigation service built and run in Otukpo,
              Benue State. We started because keeping a home or workplace clean shouldn&apos;t mean
              giving up your evenings or weekends.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
            <div className="space-y-4 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
              <p>
                The idea is simple: you should be able to hand off the cleaning the same way you
                hand off any other busywork — book it, pay for it, and know it gets done properly.
                So we built one platform that covers laundry, home cleaning, office cleaning and
                fumigation, from a single account.
              </p>
              <p>
                For laundry, a verified rider collects from your door and an approved partner shop
                washes, irons and folds every item — then we bring it back on the date you chose.
                Partner shops are not anonymous contractors: each one is a registered business whose
                owner has passed identity verification before a single order reaches them.
              </p>
              <p>
                For on-site work — home cleaning, office cleaning and fumigation — our team comes to
                you. Cleaning is quoted per space so the price fits the job; fumigation is priced by
                property size and every completed treatment comes with a certificate you can verify
                online.
              </p>
              <p>
                Every payment goes through Paystack, every order gives you a receipt, and you can
                follow a laundry order on your order page, with your rider’s name and a call button.
              </p>
              <p className="font-semibold text-[#1A0A5E]">{SITE.closingLine}</p>

              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href={SITE.phoneHref}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1A0A5E] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#2D1B8E]"
                >
                  <Phone size={16} />
                  Call {SITE.phoneDisplay}
                </a>
                <a
                  href={SITE.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#1da851]"
                >
                  <MessageCircle size={16} />
                  WhatsApp us
                </a>
              </div>
            </div>

            <div>
              <div className="relative aspect-[4/3] overflow-hidden rounded-3xl shadow-[0_28px_70px_rgba(26,10,94,0.16)]">
                <AppImage
                  src="/images/Home_cleaning.jpeg"
                  alt="A 247Sparkle cleaner deep cleaning a bathroom"
                  fill
                  className="object-cover"
                  sizes="(max-width: 1024px) 100vw, 50vw"
                />
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {PRINCIPLES.map((principle) => (
                  <div
                    key={principle.title}
                    className="rounded-2xl border border-slate-200/80 bg-white p-4"
                  >
                    <div className="flex items-start gap-2">
                      <CheckCircle2
                        size={16}
                        className="mt-0.5 shrink-0 text-[#F5C200]"
                        aria-hidden="true"
                      />
                      <div>
                        <h2 className="text-sm font-extrabold leading-snug text-[#1A0A5E]">
                          {principle.title}
                        </h2>
                        <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
                          {principle.body}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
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
                href="/become-a-partner"
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
              >
                Become a Partner
              </Link>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

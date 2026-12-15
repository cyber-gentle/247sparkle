'use client';

import { FormEvent, Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';

import PublicFooter from '@/components/PublicFooter';
import PublicNavbar from '@/components/PublicNavbar';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import LocationMap, {
  SPARKLE_LOCATION_DIRECTIONS_URL,
  SPARKLE_LOCATION_EMBED_URL,
} from '@/components/LocationMap';
import { SITE } from '@/lib/site';
import { Phone, Mail, MapPin, MessageCircle, ArrowRight } from 'lucide-react';

const QUOTE_SERVICE_OPTIONS = [
  { value: 'home_cleaning', label: 'Home Cleaning' },
  { value: 'office_cleaning', label: 'Office / Commercial Cleaning' },
  { value: 'office_fumigation', label: 'Office Fumigation' },
  { value: 'commercial_fumigation', label: 'Commercial Fumigation' },
] as const;

type QuoteServiceType = (typeof QUOTE_SERVICE_OPTIONS)[number]['value'];

function QuoteForm() {
  const searchParams = useSearchParams();
  const requested = searchParams.get('service');

  const [formData, setFormData] = useState({
    serviceType: 'home_cleaning' as QuoteServiceType,
    contactName: '',
    businessName: '',
    address: '',
    phone: '',
    email: '',
    message: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Deep links from the homepage ("Request a Home Cleaning Quote" →
  // /contact?service=home_cleaning#quote) preselect the right service.
  useEffect(() => {
    const match = QUOTE_SERVICE_OPTIONS.find((option) => option.value === requested);
    if (match) {
      setFormData((prev) => ({ ...prev, serviceType: match.value }));
    }
  }, [requested]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setFeedback({ ok: false, text: data.error ?? 'Unable to submit request right now.' });
        return;
      }

      setFeedback({
        ok: true,
        text: 'Request received. Our team will contact you shortly with a price.',
      });
      setFormData({
        serviceType: 'home_cleaning',
        contactName: '',
        businessName: '',
        address: '',
        phone: '',
        email: '',
        message: '',
      });
    } catch {
      setFeedback({ ok: false, text: 'Network error. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div id="quote" className="public-card public-card-accent scroll-mt-28">
      <div className="public-card-body">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
          Request a quote
        </p>
        <h1 className="text-3xl font-extrabold text-[#1A0A5E]">Let&apos;s Talk</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Cleaning is priced per space — tell us about yours and we will get back to you with a
          price. For laundry and fumigation you can book directly online.
        </p>
        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="c-service" className="mb-1.5 block text-sm font-semibold text-gray-700">
              What do you need?
            </label>
            <select
              id="c-service"
              value={formData.serviceType}
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  serviceType: event.target.value as QuoteServiceType,
                }))
              }
              className="public-field"
            >
              {QUOTE_SERVICE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="c-name" className="mb-1.5 block text-sm font-semibold text-gray-700">
              Full name
            </label>
            <input
              id="c-name"
              type="text"
              placeholder="Your name"
              value={formData.contactName}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, contactName: event.target.value }))
              }
              className="public-field"
              required
              minLength={2}
              maxLength={100}
            />
          </div>
          <div>
            <label
              htmlFor="c-business"
              className="mb-1.5 block text-sm font-semibold text-gray-700"
            >
              Business name <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input
              id="c-business"
              type="text"
              placeholder="If this is for a business"
              value={formData.businessName}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, businessName: event.target.value }))
              }
              className="public-field"
              maxLength={100}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="c-phone" className="mb-1.5 block text-sm font-semibold text-gray-700">
                Phone number
              </label>
              <input
                id="c-phone"
                type="tel"
                placeholder="080XXXXXXXX"
                value={formData.phone}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, phone: event.target.value }))
                }
                className="public-field"
                required
                minLength={7}
                maxLength={20}
              />
            </div>
            <div>
              <label htmlFor="c-email" className="mb-1.5 block text-sm font-semibold text-gray-700">
                Email
              </label>
              <input
                id="c-email"
                type="email"
                placeholder="you@email.com"
                value={formData.email}
                onChange={(event) =>
                  setFormData((prev) => ({ ...prev, email: event.target.value }))
                }
                className="public-field"
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="c-address" className="mb-1.5 block text-sm font-semibold text-gray-700">
              Property / office address
            </label>
            <input
              id="c-address"
              type="text"
              placeholder="Street and area, Otukpo"
              value={formData.address}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, address: event.target.value }))
              }
              className="public-field"
              required
              minLength={5}
              maxLength={300}
            />
          </div>
          <div>
            <label htmlFor="c-message" className="mb-1.5 block text-sm font-semibold text-gray-700">
              Tell us about the space
            </label>
            <textarea
              id="c-message"
              placeholder="e.g. 3-bedroom flat, bathrooms and kitchen, one-time deep clean"
              rows={4}
              value={formData.message}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, message: event.target.value }))
              }
              className="public-field"
              required
              minLength={10}
              maxLength={2000}
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-[#1A0A5E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#120843] disabled:opacity-60"
          >
            {isSubmitting ? 'Submitting...' : 'Submit Request'}
          </button>
          {feedback ? (
            <p
              className={`text-sm font-medium ${feedback.ok ? 'text-emerald-700' : 'text-slate-700'}`}
              role="status"
            >
              {feedback.text}
            </p>
          ) : null}
        </form>
      </div>
    </div>
  );
}

export default function ContactPage() {
  return (
    <>
      <PublicNavbar />
      <FloatingActionButtons />
      <main className="bg-slate-50 pb-12 pt-20 md:pb-20 md:pt-24">
        <section className="mx-auto grid w-full max-w-6xl gap-6 px-6 lg:grid-cols-2 lg:px-10">
          <Suspense
            fallback={
              <div className="public-card">
                <div className="public-card-body">Loading form...</div>
              </div>
            }
          >
            <QuoteForm />
          </Suspense>

          <div className="space-y-4 md:space-y-6">
            <div className="public-card public-card-accent">
              <div className="public-card-body">
                <h2 className="text-xl font-bold text-[#1A0A5E]">Contact Details</h2>
                <ul className="mt-5 space-y-3">
                  <li>
                    <a
                      href={SITE.phoneHref}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 transition hover:border-[#F5C200]"
                    >
                      <Phone size={18} className="shrink-0 text-[#1A0A5E]" aria-hidden="true" />
                      <span>
                        <span className="block text-xs font-bold uppercase tracking-wide text-slate-400">
                          Call us
                        </span>
                        <span className="block text-sm font-bold text-[#1A0A5E]">
                          {SITE.phoneDisplay}
                        </span>
                      </span>
                    </a>
                  </li>
                  <li>
                    <a
                      href={SITE.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 transition hover:border-[#25D366]"
                    >
                      <MessageCircle
                        size={18}
                        className="shrink-0 text-[#25D366]"
                        aria-hidden="true"
                      />
                      <span>
                        <span className="block text-xs font-bold uppercase tracking-wide text-slate-400">
                          WhatsApp
                        </span>
                        <span className="block text-sm font-bold text-[#1A0A5E]">
                          {SITE.whatsappDisplay}
                        </span>
                      </span>
                    </a>
                  </li>
                  <li>
                    <a
                      href={SITE.emailHref}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 transition hover:border-[#F5C200]"
                    >
                      <Mail size={18} className="shrink-0 text-[#CC0000]" aria-hidden="true" />
                      <span>
                        <span className="block text-xs font-bold uppercase tracking-wide text-slate-400">
                          Email
                        </span>
                        <span className="block break-all text-sm font-bold text-[#1A0A5E]">
                          {SITE.email}
                        </span>
                      </span>
                    </a>
                  </li>
                  <li className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
                    <MapPin size={18} className="shrink-0 text-[#F5C200]" aria-hidden="true" />
                    <span>
                      <span className="block text-xs font-bold uppercase tracking-wide text-slate-400">
                        Location
                      </span>
                      <span className="block text-sm font-bold text-[#1A0A5E]">
                        {SITE.city}, {SITE.state}
                      </span>
                    </span>
                  </li>
                </ul>
                <p className="mt-4 text-xs leading-relaxed text-slate-500">
                  Online booking is open 24/7. Phone and WhatsApp messages are answered during
                  working hours.
                </p>
              </div>
            </div>

            <div className="public-card overflow-hidden">
              <LocationMap
                embedUrl={SPARKLE_LOCATION_EMBED_URL}
                title="247Sparkle location — Otukpo"
                className="h-72 w-full border-0"
              />
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
                <p className="text-xs font-semibold text-slate-500">
                  247Sparkle · {SITE.city}, {SITE.state}
                </p>
                <a
                  href={SPARKLE_LOCATION_DIRECTIONS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 rounded-lg bg-[#1A0A5E] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#2D1B8E]"
                >
                  Get Directions
                </a>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
              Ready to book laundry or fumigation straight away?{' '}
              <Link
                href="/customer/signup"
                className="inline-flex items-center gap-1 font-bold text-[#1A0A5E] underline decoration-[#F5C200] decoration-2 underline-offset-2"
              >
                Book online
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}

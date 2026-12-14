'use client';

import { FormEvent, useState } from 'react';
import { Loader2, Send } from 'lucide-react';

/**
 * Business quote request form. Posts to the existing public /api/quotations
 * endpoint (serviceType must be one of the three business types it accepts).
 * Same validation bounds as the API so a mistyped field is caught here first.
 */
export default function BusinessQuoteForm() {
  const [formData, setFormData] = useState({
    serviceType: 'office_cleaning',
    contactName: '',
    businessName: '',
    phone: '',
    email: '',
    address: '',
    message: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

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
        setFeedback({ ok: false, text: data.error ?? 'Unable to submit your request right now.' });
        return;
      }

      setFeedback({
        ok: true,
        text: 'Request received. Our team will contact you about your quote shortly.',
      });
      setFormData({
        serviceType: 'office_cleaning',
        contactName: '',
        businessName: '',
        phone: '',
        email: '',
        address: '',
        message: '',
      });
    } catch {
      setFeedback({ ok: false, text: 'Network error. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="public-card public-card-accent">
      <div className="public-card-body">
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
          Business quote
        </p>
        <h2 className="text-2xl font-extrabold text-[#1A0A5E]">
          Request a Business Cleaning Quote
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Tell us about your space and we will get back to you with a price. No obligation.
        </p>

        <form className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
          <div className="sm:col-span-2">
            <label
              htmlFor="bq-service"
              className="mb-1.5 block text-sm font-semibold text-gray-700"
            >
              Service needed
            </label>
            <select
              id="bq-service"
              value={formData.serviceType}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, serviceType: event.target.value }))
              }
              className="public-field"
            >
              <option value="office_cleaning">Office / Commercial Cleaning</option>
              <option value="office_fumigation">Office Fumigation</option>
              <option value="commercial_fumigation">Commercial Fumigation</option>
            </select>
          </div>

          <div>
            <label htmlFor="bq-name" className="mb-1.5 block text-sm font-semibold text-gray-700">
              Full name
            </label>
            <input
              id="bq-name"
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
              htmlFor="bq-business"
              className="mb-1.5 block text-sm font-semibold text-gray-700"
            >
              Business name <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input
              id="bq-business"
              type="text"
              placeholder="Your business"
              value={formData.businessName}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, businessName: event.target.value }))
              }
              className="public-field"
              maxLength={100}
            />
          </div>

          <div>
            <label htmlFor="bq-phone" className="mb-1.5 block text-sm font-semibold text-gray-700">
              Phone number
            </label>
            <input
              id="bq-phone"
              type="tel"
              placeholder="080XXXXXXXX"
              value={formData.phone}
              onChange={(event) => setFormData((prev) => ({ ...prev, phone: event.target.value }))}
              className="public-field"
              required
              minLength={7}
              maxLength={20}
            />
          </div>

          <div>
            <label htmlFor="bq-email" className="mb-1.5 block text-sm font-semibold text-gray-700">
              Email
            </label>
            <input
              id="bq-email"
              type="email"
              placeholder="you@business.com"
              value={formData.email}
              onChange={(event) => setFormData((prev) => ({ ...prev, email: event.target.value }))}
              className="public-field"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="bq-address"
              className="mb-1.5 block text-sm font-semibold text-gray-700"
            >
              Office / premises address
            </label>
            <input
              id="bq-address"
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

          <div className="sm:col-span-2">
            <label
              htmlFor="bq-message"
              className="mb-1.5 block text-sm font-semibold text-gray-700"
            >
              Tell us about your space
            </label>
            <textarea
              id="bq-message"
              rows={4}
              placeholder="e.g. Two-floor office, about 8 rooms, weekly cleaning, prefer weekends"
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

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1A0A5E] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#120843] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Send size={16} />
                  Request a Business Cleaning Quote
                </>
              )}
            </button>
            {feedback ? (
              <p
                role="status"
                className={`mt-3 text-sm font-medium ${
                  feedback.ok ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {feedback.text}
              </p>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}

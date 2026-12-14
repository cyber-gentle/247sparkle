import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

import PublicFooter from '@/components/PublicFooter';
import FinalCtaSection from '@/app/homepage/components/FinalCtaSection';
import ProblemSolutionSection from '@/app/homepage/components/ProblemSolutionSection';
import FaqSection from '@/app/homepage/components/FaqSection';
import ValuePropSection from '@/app/homepage/components/ValuePropSection';
import { ALL_FAQS, HOMEPAGE_FAQS } from '@/lib/faqs';
import { SITE } from '@/lib/site';

describe('public footer', () => {
  it('links legal pages to real destinations, not the homepage or placeholders', () => {
    const markup = renderToStaticMarkup(<PublicFooter />);

    expect(markup).toContain('href="/policies#payment-refund"');
    expect(markup).toContain('href="/policies#privacy"');
    expect(markup).toContain('href="/policies#ordering"');
    // No dead links: the footer previously pointed every legal link at "/".
    expect(markup).not.toContain('href="#"');
  });

  it('shows the verified contact details from the single site config', () => {
    const markup = renderToStaticMarkup(<PublicFooter />);

    expect(markup).toContain(SITE.phoneDisplay);
    expect(markup).toContain(SITE.email);
    expect(markup).toContain(SITE.city);
  });
});

describe('homepage positioning sections', () => {
  it('states the brand proposition and audience messages in the problem/solution section', () => {
    const markup = renderToStaticMarkup(<ProblemSolutionSection />);

    expect(markup).toContain('Cleaning Shouldn&#x27;t Take Over Your Life.');
    expect(markup).toContain('Spend More Time Living. Leave the Cleaning to Us.');
    expect(markup).toContain('More Comfort at Home. Less Work on Your Hands.');
    expect(markup).toContain('A Cleaner Workplace Makes a Better Impression.');
  });

  it('carries the value proposition headline and no unsubstantiated superlatives', () => {
    const markup = renderToStaticMarkup(<ValuePropSection />);

    expect(markup).toContain('More Than Cleaning. It&#x27;s Convenience You Can Count On.');
    expect(markup.toLowerCase()).not.toContain('most trusted');
    expect(markup.toLowerCase()).not.toContain('number one');
    expect(markup.toLowerCase()).not.toContain('unmatched');
  });

  it('renders the final conversion section with the required CTA', () => {
    const markup = renderToStaticMarkup(<FinalCtaSection />);

    expect(markup).toContain('Ready for a Cleaner, Easier Routine?');
    expect(markup).toContain('Book Your Service Today');
    expect(markup).toContain('Choose your service and let 247Sparkle take care of the rest.');
  });

  it('renders homepage FAQs and links to the full FAQ page', () => {
    const markup = renderToStaticMarkup(<FaqSection />);

    for (const faq of HOMEPAGE_FAQS) {
      expect(markup).toContain(faq.question.replace(/&/g, '&amp;').replace(/'/g, '&#x27;'));
    }
    expect(markup).toContain('href="/faqs"');
  });
});

describe('FAQ content accuracy', () => {
  it('quotes the rider commission from the real commission constant', () => {
    const riderFaq = ALL_FAQS.find((f) => f.id === 'faq-rider');
    expect(riderFaq?.answer).toContain('₦200');
  });

  it('describes the actual cancellation/refund terms rather than inventing them', () => {
    const refundFaq = ALL_FAQS.find((f) => f.id === 'faq-cancel-refund');
    expect(refundFaq?.answer).toContain('3–5 working days');
    expect(refundFaq?.answer).toContain('pickup and delivery charges are non-refundable');
  });

  it('does not claim a service area beyond Otukpo', () => {
    const areas = ALL_FAQS.find((f) => f.id === 'faq-areas');
    expect(areas?.answer).toContain('Otukpo');
    expect(areas?.answer.toLowerCase()).not.toContain('makurdi');
    expect(areas?.answer.toLowerCase()).not.toContain('abuja');
  });
});

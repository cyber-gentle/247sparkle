import React from 'react';
import type { Metadata } from 'next';
import PublicNavbar from '@/components/PublicNavbar';
import PublicFooter from '@/components/PublicFooter';
import FloatingActionButtons from '@/components/FloatingActionButtons';
import JsonLdScript from '@/components/JsonLdScript';
import { localBusinessJsonLd, websiteJsonLd, faqJsonLd } from '@/lib/structured-data';
import { HOMEPAGE_FAQS } from '@/lib/faqs';
import HeroSection from './components/HeroSection';
import ProblemSolutionSection from './components/ProblemSolutionSection';
import ServicesSection from './components/ServicesSection';
import ValuePropSection from './components/ValuePropSection';
import HowItWorksSection from './components/HowItWorksSection';
import TestimonialsSection from './components/TestimonialsSection';
import PartnerBanner from './components/PartnerBanner';
import FaqSection from './components/FaqSection';
import FinalCtaSection from './components/FinalCtaSection';

export const metadata: Metadata = {
  title: '247Sparkle | Laundry, Home & Office Cleaning in Otukpo',
  description:
    'Enjoy convenient laundry, home cleaning, office cleaning and fumigation services in Otukpo, Benue State. Book with 247Sparkle today.',
  alternates: { canonical: '/' },
};

export default function HomepagePage() {
  return (
    <>
      <JsonLdScript data={localBusinessJsonLd()} />
      <JsonLdScript data={websiteJsonLd()} />
      <JsonLdScript data={faqJsonLd(HOMEPAGE_FAQS)} />
      <PublicNavbar />
      <FloatingActionButtons />
      <main>
        <HeroSection />
        <ProblemSolutionSection />
        <ServicesSection />
        <ValuePropSection />
        <HowItWorksSection />
        <TestimonialsSection />
        <PartnerBanner />
        <FaqSection />
        <FinalCtaSection />
      </main>
      <PublicFooter />
    </>
  );
}

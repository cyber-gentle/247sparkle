import { SITE, siteUrl } from '@/lib/site';

/**
 * schema.org JSON-LD builders for the public site. Only verified business
 * information goes in here: name, what the business does, where it is, and
 * how to reach it. No aggregateRating, review counts or priceRange — those
 * cannot be substantiated and inventing them would mislead both customers
 * and search engines.
 */

export type JsonLd = Record<string, unknown>;

export function localBusinessJsonLd(): JsonLd {
  const url = siteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `${url}/#business`,
    name: SITE.legalName,
    alternateName: SITE.name,
    slogan: SITE.tagline,
    description:
      'Laundry, home cleaning, office cleaning and fumigation services in Otukpo, Benue State. Book online, pay securely and track your order.',
    url,
    telephone: `+234${SITE.phoneRaw.replace(/^0/, '')}`,
    email: SITE.email,
    address: {
      '@type': 'PostalAddress',
      addressLocality: SITE.city,
      addressRegion: SITE.state,
      addressCountry: SITE.country,
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: SITE.geo.lat,
      longitude: SITE.geo.lng,
    },
    areaServed: {
      '@type': 'City',
      name: SITE.city,
    },
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Services',
      itemListElement: [
        'Laundry & garment care',
        'Residential cleaning',
        'Office & commercial cleaning',
        'Fumigation & pest control',
      ].map((name) => ({
        '@type': 'Offer',
        itemOffered: { '@type': 'Service', name },
      })),
    },
  };
}

export function websiteJsonLd(): JsonLd {
  const url = siteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${url}/#website`,
    url,
    name: SITE.name,
    publisher: { '@id': `${url}/#business` },
    inLanguage: 'en-NG',
  };
}

export function faqJsonLd(faqs: { question: string; answer: string }[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  };
}

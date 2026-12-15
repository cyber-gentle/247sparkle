/**
 * Single source of truth for public business information shown on the
 * marketing site. Contact details were previously repeated in the navbar,
 * footer, hero, about and contact components; keeping them here means a
 * phone number or address only ever changes in one place.
 *
 * Everything in this file is verified business information. Do not add
 * claims, ratings, counts or guarantees here that the business cannot
 * substantiate.
 */

export const SITE = {
  name: '247Sparkle',
  legalName: '247Sparkle Laundry & Cleaning Services',
  tagline: 'Life Gets Busy. We Keep Things Clean.',
  closingLine: '247Sparkle. We take care of the cleaning, so you can take care of life.',
  city: 'Otukpo',
  state: 'Benue State',
  country: 'NG',
  countryName: 'Nigeria',
  phoneDisplay: '0903 966 1885',
  phoneRaw: '09039661885',
  phoneHref: 'tel:09039661885',
  whatsappDisplay: '0705 225 8764',
  whatsappRaw: '07052258764',
  whatsappUrl: 'https://wa.me/2347052258764',
  email: 'info.247sparkle@gmail.com',
  emailHref: 'mailto:info.247sparkle@gmail.com',
  // Exact pinned location used by the contact page map.
  geo: { lat: 7.208123063691493, lng: 8.155817636334003 },
} as const;

/** Public site origin used for metadata, sitemap and structured data. */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://two47sparkle.onrender.com').replace(
    /\/+$/,
    ''
  );
}

/** The four primary service categories, in the order used across the site. */
export const SERVICE_CATEGORIES = [
  {
    id: 'laundry',
    name: 'Laundry & Garment Care',
    shortName: 'Laundry',
    headline: 'Fresh Clothes. Less Effort.',
  },
  {
    id: 'home-cleaning',
    name: 'Residential Cleaning',
    shortName: 'Home Cleaning',
    headline: 'Come Home to a Space That Feels Fresh.',
  },
  {
    id: 'office-cleaning',
    name: 'Office & Commercial Cleaning',
    shortName: 'Office Cleaning',
    headline: 'Your Business Deserves a Cleaner Environment.',
  },
  {
    id: 'fumigation',
    name: 'Fumigation & Pest Control',
    shortName: 'Fumigation',
    headline: 'Protect Your Space. Take Control of Pests.',
  },
] as const;

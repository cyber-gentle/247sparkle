import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // Portals and APIs are for signed-in users or machines, not crawlers.
      disallow: [
        '/api/',
        '/admin',
        '/admin-dashboard',
        '/customer/',
        '/customer-dashboard',
        '/partner/',
        '/rider/',
        '/forgot-password',
        '/reset-password',
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}

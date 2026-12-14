import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';

/** Public marketing pages only — never portals, dashboards or APIs. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const now = new Date();

  const pages: { path: string; priority: number; changeFrequency: 'weekly' | 'monthly' }[] = [
    { path: '/', priority: 1, changeFrequency: 'weekly' },
    { path: '/services', priority: 0.9, changeFrequency: 'weekly' },
    { path: '/business-solutions', priority: 0.8, changeFrequency: 'monthly' },
    { path: '/how-it-works', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/why-choose-us', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/become-a-partner', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/about', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/faqs', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/contact', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/policies', priority: 0.3, changeFrequency: 'monthly' },
    { path: '/verify', priority: 0.3, changeFrequency: 'monthly' },
  ];

  return pages.map((page) => ({
    url: `${base}${page.path === '/' ? '' : page.path}`,
    lastModified: now,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}

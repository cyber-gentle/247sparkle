import React from 'react';
import type { Metadata, Viewport } from 'next';
import { Toaster } from 'sonner';
import { siteUrl } from '@/lib/site';
import '../styles/tailwind.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: '247Sparkle | Laundry, Home & Office Cleaning in Otukpo',
    template: '%s | 247Sparkle',
  },
  description:
    'Enjoy convenient laundry, home cleaning, office cleaning and fumigation services in Otukpo, Benue State. Book with 247Sparkle today.',
  applicationName: '247Sparkle',
  openGraph: {
    type: 'website',
    siteName: '247Sparkle',
    locale: 'en_NG',
    title: '247Sparkle | Laundry, Home & Office Cleaning in Otukpo',
    description:
      'Enjoy convenient laundry, home cleaning, office cleaning and fumigation services in Otukpo, Benue State. Book with 247Sparkle today.',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', type: 'image/x-icon' },
      { url: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { url: '/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-NG">
      <body>
        {/*
          One toaster for the whole app. Page-level toasts render in every
          mounted position at once because sonner's store is global.
        */}
        <Toaster position="top-center" richColors />
        {children}
      </body>
    </html>
  );
}

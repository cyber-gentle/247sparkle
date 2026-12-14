import React from 'react';
import type { Metadata, Viewport } from 'next';
import { Toaster } from 'sonner';
import '../styles/tailwind.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: '247Sparkle — Otukpo Laundry & Cleaning Delivered',
  description:
    '247Sparkle delivers reliable on-demand laundry, home cleaning, and fumigation services across Otukpo — with pickup, secure payment, and doorstep delivery, 24/7.',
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
    <html lang="en">
      <body>
        {/*
          One toaster for the whole app. Nine pages used to mount their own
          on top of this one; sonner's toast store is global, so a single
          message rendered in every mounted position at once (a "Signed out"
          toast was visible in three places during one redirect).

          Widths are pinned because sonner's default is a fixed 356px box:
          fine on desktop, wider than a 320px phone can show. The top offset
          clears the fixed navbar on public pages.
        */}
        <Toaster position="top-center" richColors />
        {children}
      </body>
    </html>
  );
}

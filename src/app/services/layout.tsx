import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Services — Laundry, Home Cleaning, Office Cleaning & Fumigation in Otukpo',
  description:
    'Laundry and garment care, residential cleaning, office and commercial cleaning, and fumigation in Otukpo. Live per-item and per-property prices, with pickup and delivery.',
  alternates: { canonical: '/services' },
};

export default function ServicesLayout({ children }: { children: React.ReactNode }) {
  return children;
}

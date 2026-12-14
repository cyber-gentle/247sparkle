'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import AppLogo from '@/components/ui/AppLogo';
import { SITE } from '@/lib/site';
import { Phone, Mail, MapPin, MessageCircle } from 'lucide-react';

const FOOTER_SERVICES = [
  { label: 'Laundry & Garment Care', href: '/services#laundry' },
  { label: 'Residential Cleaning', href: '/services#home-cleaning' },
  { label: 'Office & Commercial Cleaning', href: '/services#office-cleaning' },
  { label: 'Fumigation & Pest Control', href: '/services#fumigation' },
  { label: 'Pickup & Delivery', href: '/how-it-works' },
];

const FOOTER_QUICK_LINKS = [
  { label: 'Book a Service', href: '/customer/signup' },
  { label: 'How It Works', href: '/how-it-works' },
  { label: 'Why Choose Us', href: '/why-choose-us' },
  { label: 'Business Solutions', href: '/business-solutions' },
  { label: 'Become a Partner', href: '/become-a-partner' },
  { label: 'About Us', href: '/about' },
  { label: 'FAQs', href: '/faqs' },
  { label: 'Verify a Certificate', href: '/verify' },
];

const FOOTER_TABS = [
  { id: 'services', label: 'Services' },
  { id: 'quick-links', label: 'Quick Links' },
  { id: 'contact', label: 'Contact Us' },
] as const;

type FooterTabId = (typeof FOOTER_TABS)[number]['id'];

function ServicesList({ linkClassName = '' }: { linkClassName?: string }) {
  return (
    <ul className="space-y-2.5">
      {FOOTER_SERVICES.map((service) => (
        <li key={`footer-service-${service.label.toLowerCase().replace(/\s+/g, '-')}`}>
          <Link
            href={service.href}
            className={`text-sm text-white/65 transition-colors hover:text-white ${linkClassName}`}
          >
            {service.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function QuickLinksList({ linkClassName = '' }: { linkClassName?: string }) {
  return (
    <ul className="space-y-2.5">
      {FOOTER_QUICK_LINKS.map((link) => (
        <li key={`footer-link-${link.label.toLowerCase().replace(/\s+/g, '-')}`}>
          <Link
            href={link.href}
            className={`text-sm text-white/65 transition-colors hover:text-white ${linkClassName}`}
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ContactList({ centered = false }: { centered?: boolean }) {
  const rowAlign = centered ? ' justify-center' : '';

  return (
    <ul className="space-y-3">
      <li className={`flex items-start gap-2.5 text-sm text-white/65${rowAlign}`}>
        <MapPin size={16} className="mt-0.5 shrink-0 text-[#F5C200]" />
        {SITE.city}, {SITE.state}
      </li>
      <li>
        <a
          href={SITE.phoneHref}
          className={`flex items-center gap-2.5 text-sm text-white/65 transition-colors hover:text-white${rowAlign}`}
        >
          <Phone size={16} className="shrink-0 text-[#F5C200]" />
          {SITE.phoneDisplay}
        </a>
      </li>
      <li>
        <a
          href={`tel:${SITE.whatsappRaw}`}
          className={`flex items-center gap-2.5 text-sm text-white/65 transition-colors hover:text-white${rowAlign}`}
        >
          <Phone size={16} className="shrink-0 text-[#F5C200]" />
          {SITE.whatsappDisplay} (WhatsApp)
        </a>
      </li>
      <li>
        <a
          href={SITE.emailHref}
          className={`flex items-center gap-2.5 text-sm text-white/65 transition-colors hover:text-white${rowAlign}`}
        >
          <Mail size={16} className="shrink-0 text-[#F5C200]" />
          {SITE.email}
        </a>
      </li>
      <li>
        <a
          href={SITE.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-2 rounded-lg bg-[#25D366] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1da851]"
        >
          <MessageCircle size={15} />
          Chat on WhatsApp
        </a>
      </li>
    </ul>
  );
}

/**
 * Phone-only tab strip. The three footer sections collapse into a single row of
 * tabs with one centered panel underneath, which keeps the mobile page short
 * without hiding anything. Desktop keeps the classic four-column layout.
 */
function MobileFooterTabs() {
  const [activeTab, setActiveTab] = useState<FooterTabId>('services');
  const [isOpen, setIsOpen] = useState(true);
  const [panelHeight, setPanelHeight] = useState<number | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<FooterTabId, HTMLButtonElement | null>>>({});

  // Measure the active panel so the open/close and tab-to-tab height changes
  // can be handed off to a plain CSS transition.
  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;

    const measure = () => setPanelHeight(element.scrollHeight);
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [activeTab]);

  const handleTabClick = (tabId: FooterTabId) => {
    if (tabId === activeTab) {
      setIsOpen((previous) => !previous);
      return;
    }
    setActiveTab(tabId);
    setIsOpen(true);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const lastIndex = FOOTER_TABS.length - 1;
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') nextIndex = index === lastIndex ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') nextIndex = index === 0 ? lastIndex : index - 1;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = lastIndex;

    if (nextIndex === null) return;

    event.preventDefault();
    const nextTab = FOOTER_TABS[nextIndex];
    setActiveTab(nextTab.id);
    setIsOpen(true);
    tabRefs.current[nextTab.id]?.focus();
  };

  const activeLabel = FOOTER_TABS.find((tab) => tab.id === activeTab)?.label ?? '';

  return (
    <div className="mt-10 md:hidden">
      <div
        role="tablist"
        aria-label="Footer sections"
        className="grid grid-cols-3 border-b border-white/10"
      >
        {FOOTER_TABS.map((tab, index) => {
          const isActive = tab.id === activeTab;
          const isSelected = isActive && isOpen;

          return (
            <button
              key={tab.id}
              id={`footer-tab-${tab.id}`}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-expanded={isSelected}
              aria-controls="footer-tabpanel"
              tabIndex={isActive ? 0 : -1}
              onClick={() => handleTabClick(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`relative flex min-h-[44px] items-center justify-center rounded-t-lg px-1 pb-3 pt-2 text-center text-[11px] font-bold uppercase leading-tight tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C200]/70 ${
                isActive ? 'text-[#F5C200]' : 'text-white/65 hover:text-white'
              }`}
            >
              {tab.label}
              <span
                aria-hidden="true"
                className={`absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[#F5C200] transition-all duration-300 ease-out ${
                  isSelected ? 'scale-x-100 opacity-100' : 'scale-x-50 opacity-0'
                }`}
              />
            </button>
          );
        })}
      </div>

      <div
        id="footer-tabpanel"
        role="tabpanel"
        aria-labelledby={`footer-tab-${activeTab}`}
        inert={!isOpen}
        style={{ height: isOpen ? (panelHeight ?? undefined) : 0 }}
        className={`overflow-hidden transition-[height,opacity] duration-300 ease-out ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div ref={contentRef} className="px-2 pb-1 pt-6 text-center">
          <h4 className="mb-4 text-sm font-bold uppercase tracking-widest text-[#F5C200]">
            {activeLabel}
          </h4>
          {activeTab === 'services' ? <ServicesList linkClassName="inline-block py-1" /> : null}
          {activeTab === 'quick-links' ? (
            <QuickLinksList linkClassName="inline-block py-1" />
          ) : null}
          {activeTab === 'contact' ? <ContactList centered /> : null}
        </div>
      </div>
    </div>
  );
}

const FOOTER_LEGAL_LINKS = [
  { label: 'Ordering & Payment Terms', href: '/policies#ordering' },
  { label: 'Payment & Refund Terms', href: '/policies#payment-refund' },
  { label: 'Privacy Policy', href: '/policies#privacy' },
];

export default function PublicFooter() {
  return (
    <footer className="bg-[#1A0A5E] text-white">
      <div className="mx-auto max-w-screen-2xl px-6 py-16 lg:px-10">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
          {/* Brand */}
          <div className="text-center md:text-left lg:col-span-1">
            <div className="mb-4 flex items-center justify-center gap-2.5 md:justify-start">
              <AppLogo width={196} height={52} showWordmark tone="dark" />
            </div>
            <p className="mb-3 text-sm font-semibold text-white/85">{SITE.tagline}</p>
            <p className="mb-5 text-sm leading-relaxed text-white/65">
              Laundry, home cleaning, office cleaning and fumigation in Otukpo, Benue State. Book
              online, pay securely, track your order.
            </p>
            <div className="flex items-center justify-center gap-3 md:justify-start">
              <a
                href={SITE.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 transition-colors hover:bg-[#25D366]"
                aria-label="WhatsApp"
              >
                <MessageCircle size={18} />
              </a>
              <a
                href={SITE.phoneHref}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 transition-colors hover:bg-[#F5C200] hover:text-[#1A0A5E]"
                aria-label="Call 247Sparkle"
              >
                <Phone size={18} />
              </a>
              <a
                href={SITE.emailHref}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 transition-colors hover:bg-[#F5C200] hover:text-[#1A0A5E]"
                aria-label="Email 247Sparkle"
              >
                <Mail size={18} />
              </a>
            </div>
          </div>

          {/* Services */}
          <div className="hidden md:block">
            <h4 className="mb-4 text-sm font-bold uppercase tracking-widest text-[#F5C200]">
              Services
            </h4>
            <ServicesList />
          </div>

          {/* Quick Links */}
          <div className="hidden md:block">
            <h4 className="mb-4 text-sm font-bold uppercase tracking-widest text-[#F5C200]">
              Quick Links
            </h4>
            <QuickLinksList />
          </div>

          {/* Contact */}
          <div className="hidden md:block">
            <h4 className="mb-4 text-sm font-bold uppercase tracking-widest text-[#F5C200]">
              Contact Us
            </h4>
            <ContactList />
          </div>
        </div>

        {/* Phone-only collapsible version of the three lists above */}
        <MobileFooterTabs />

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 md:flex-row">
          <p className="text-center text-sm text-white/40 md:text-left">
            © {new Date().getFullYear()} {SITE.legalName}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 md:gap-6">
            {FOOTER_LEGAL_LINKS.map((link) => (
              <Link
                key={`footer-legal-${link.label.toLowerCase().replace(/\s+/g, '-')}`}
                href={link.href}
                className="text-xs text-white/40 transition-colors hover:text-white/70"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}

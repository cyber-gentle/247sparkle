'use client';
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import AppLogo from '@/components/ui/AppLogo';
import { SITE } from '@/lib/site';
import { Menu, X, Phone, MessageCircle, ChevronDown, User, Handshake, Bike } from 'lucide-react';

// Desktop bar: the six destinations a visitor needs on the way to a booking.
// FAQs, About and Contact live in the footer and the mobile menu, and are
// linked in-page where they matter (FAQ section, about section, closing CTA).
const DESKTOP_LINKS = [
  { label: 'Services', href: '/services' },
  { label: 'How It Works', href: '/how-it-works' },
  { label: 'Why Us', href: '/why-choose-us' },
  { label: 'Business', href: '/business-solutions' },
  { label: 'Partners', href: '/become-a-partner' },
  { label: 'About', href: '/about' },
  { label: 'Contact', href: '/contact' },
];

// Full mobile menu — includes everything.
const MOBILE_LINKS = [
  { label: 'Home', href: '/' },
  { label: 'Services', href: '/services' },
  { label: 'How It Works', href: '/how-it-works' },
  { label: 'Why Choose Us', href: '/why-choose-us' },
  { label: 'Business Solutions', href: '/business-solutions' },
  { label: 'Become a Partner', href: '/become-a-partner' },
  { label: 'About Us', href: '/about' },
  { label: 'FAQs', href: '/faqs' },
  { label: 'Contact', href: '/contact' },
];

// Portal logins. Admin is visually separated — it is an internal tool, not a
// self-service portal, but staff need one obvious way in.
const PORTAL_LINKS = [
  { label: 'Customer', href: '/customer/login', icon: User },
  { label: 'Partner', href: '/partner/login', icon: Handshake },
  { label: 'Rider', href: '/rider/login', icon: Bike },
];

export default function PublicNavbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const pathname = usePathname();
  const solidNavbar = scrolled || pathname !== '/';
  const loginRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close the login dropdown on outside click, Escape, or navigation.
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (loginRef.current && !loginRef.current.contains(event.target as Node)) {
        setLoginOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLoginOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    setLoginOpen(false);
    setMobileOpen(false);
  }, [pathname]);

  return (
    <>
      <nav
        className={`fixed left-0 right-0 top-0 z-50 transition-all duration-300 ${
          solidNavbar ? 'bg-white/95 shadow-md backdrop-blur-md' : 'bg-transparent'
        }`}
      >
        <div className="mx-auto max-w-screen-2xl px-6 lg:px-10">
          <div className="flex h-16 items-center justify-between lg:h-20">
            {/* Logo */}
            <Link href="/" className="group flex items-center gap-2.5">
              <AppLogo width={180} height={48} showWordmark tone={solidNavbar ? 'light' : 'dark'} />
            </Link>

            {/* Desktop Nav */}
            <div className="hidden items-center gap-0.5 lg:flex">
              {DESKTOP_LINKS.map((link) => {
                const active = pathname.startsWith(link.href);
                return (
                  <Link
                    key={`nav-${link.label.toLowerCase().replace(/\s+/g, '-')}`}
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={`rounded-lg px-2.5 py-2 text-[13.5px] font-semibold transition-all duration-150 xl:px-3 ${
                      solidNavbar
                        ? active
                          ? 'text-[#CC0000]'
                          : 'text-[#1A0A5E] hover:bg-[#1A0A5E]/5'
                        : active
                          ? 'text-[#F5C200]'
                          : 'text-white hover:bg-white/10'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </div>

            {/* Desktop CTAs */}
            <div className="hidden items-center gap-3 lg:flex">
              <a
                href={SITE.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Chat on WhatsApp"
                title="Chat on WhatsApp"
                className={`flex items-center transition-colors ${
                  solidNavbar
                    ? 'text-gray-600 hover:text-[#25D366]'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                <MessageCircle size={18} />
              </a>

              {/* Login dropdown */}
              <div ref={loginRef} className="relative">
                <button
                  type="button"
                  onClick={() => setLoginOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={loginOpen}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13.5px] font-semibold transition-colors ${
                    solidNavbar
                      ? 'text-[#1A0A5E] hover:bg-[#1A0A5E]/5'
                      : 'text-white hover:bg-white/10'
                  }`}
                >
                  Login
                  <ChevronDown
                    size={15}
                    className={`transition-transform duration-200 ${loginOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {loginOpen && (
                  <div
                    role="menu"
                    aria-label="Portal logins"
                    className="absolute right-0 top-full mt-2 w-52 rounded-xl border border-slate-100 bg-white p-2 shadow-xl"
                  >
                    {PORTAL_LINKS.map((portal) => (
                      <Link
                        key={`login-${portal.label.toLowerCase()}`}
                        href={portal.href}
                        role="menuitem"
                        onClick={() => setLoginOpen(false)}
                        className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-[#F5C200]/15 hover:text-[#1A0A5E]"
                      >
                        <portal.icon size={16} className="shrink-0 text-[#1A0A5E]" />
                        {portal.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <Link
                href="/customer/signup"
                className="rounded-xl bg-[#F5C200] px-4 py-2.5 text-[13.5px] font-bold text-[#1A0A5E] shadow-gold transition-all duration-150 hover:bg-[#E6B000] active:scale-95"
              >
                Book Now
              </Link>
            </div>

            {/* Mobile Menu Toggle */}
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className={`rounded-lg p-2 transition-colors lg:hidden ${
                solidNavbar ? 'text-[#1A0A5E] hover:bg-gray-100' : 'text-white hover:bg-white/10'
              }`}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        <div
          className={`overflow-hidden border-t border-gray-100 bg-white shadow-lg transition-all duration-300 lg:hidden ${
            mobileOpen ? 'max-h-[820px] opacity-100' : 'max-h-0 opacity-0'
          }`}
        >
          <div className="flex flex-col gap-0.5 px-6 py-4">
            {MOBILE_LINKS.map((link) => (
              <Link
                key={`mobile-nav-${link.label.toLowerCase().replace(/\s+/g, '-')}`}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-4 py-2.5 text-sm font-semibold text-[#1A0A5E] transition-colors hover:bg-[#F5C200]/10"
              >
                {link.label}
              </Link>
            ))}

            {/* Portal logins */}
            <div className="border-t border-gray-100 pt-3">
              <p className="px-4 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Sign in to your account
              </p>
              {PORTAL_LINKS.map((portal) => (
                <Link
                  key={`mobile-login-${portal.label.toLowerCase()}`}
                  href={portal.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm font-semibold text-[#1A0A5E] transition-colors hover:bg-[#F5C200]/10"
                >
                  <portal.icon size={16} className="text-[#1A0A5E]" />
                  {portal.label}
                </Link>
              ))}
            </div>

            <div className="flex flex-col gap-2 border-t border-gray-100 pt-3">
              <a
                href={SITE.phoneHref}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-gray-600"
              >
                <Phone size={16} /> {SITE.phoneDisplay}
              </a>
              <Link
                href="/customer/signup"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl bg-[#F5C200] px-5 py-3 text-center text-sm font-bold text-[#1A0A5E] transition-all hover:bg-[#E6B000]"
              >
                Book Now
              </Link>
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}

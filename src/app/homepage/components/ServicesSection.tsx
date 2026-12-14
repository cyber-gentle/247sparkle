import React from 'react';
import Link from 'next/link';
import AppImage from '@/components/ui/AppImage';
import { ArrowRight, Shirt, Home, Building2, Bug } from 'lucide-react';

const SERVICES = [
  {
    id: 'service-laundry',
    icon: Shirt,
    title: 'Laundry',
    subtitle: 'Wash, Iron & Fold',
    description:
      'Everyday wear, office outfits, Agbada and lace — separated, washed to the care label, ironed and folded. Billed per item from ₦500.',
    image: '/images/bg-image.jpeg',
    imageAlt: 'Modern laundry room with washing machines and clean clothes',
    imagePosition: 'center',
    accent: '#F5C200',
    tags: ['Wash & Fold', 'Iron & Press', 'Free Delivery'],
    price: 'From ₦500/item',
  },
  {
    id: 'service-home-cleaning',
    icon: Home,
    title: 'Home Cleaning',
    subtitle: 'Residential Deep Clean',
    description:
      'Bedrooms, kitchen, bathrooms and living areas, cleaned top to bottom. Fixed price agreed before the visit, equipment included.',
    image: '/images/home_cleaning__2__.jpeg',
    imageAlt: 'A bathroom being deep cleaned during a residential home cleaning visit',
    imagePosition: 'center',
    accent: '#1A0A5E',
    tags: ['Residential', 'Weekly/Monthly', 'Equipment Included'],
    price: 'Fixed pricing',
  },
  {
    id: 'service-office-cleaning',
    icon: Building2,
    title: 'Office Cleaning',
    subtitle: 'Commercial Spaces',
    description:
      'We clean after hours or before opening, so your team walks into a fresh office. Priced per visit or on a monthly contract.',
    image: '/images/Office_cleaning.jpeg',
    imageAlt: 'Office staff cleaning a modern workspace',
    imagePosition: 'center',
    accent: '#CC0000',
    tags: ['Commercial', 'Scheduled', 'Customized Plans'],
    price: 'Get a quote',
  },
  {
    id: 'service-fumigation',
    icon: Bug,
    title: 'Fumigation',
    subtitle: 'Pest Control & Certification',
    description:
      'Licensed treatment for homes and offices, carried out by certified technicians. You get a certificate on completion, verifiable on our site.',
    image: '/images/fumigation-home.jpg',
    imageAlt: 'Two fumigation technicians in protective coveralls treating a bright living room',
    imagePosition: 'center',
    accent: '#059669',
    tags: ['Licensed', 'Safe & Effective', 'Certificate Included'],
    price: 'From ₦8,000',
  },
];

/**
 * Four services do not fit four columns at 1440px without each card becoming a
 * narrow strip where the description sets to eight or nine words a line. Two
 * wide cards per row gives the photograph room and lets the copy breathe.
 */
export default function ServicesSection() {
  return (
    <section id="services" className="bg-[#F7F6FB] py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-screen-2xl px-5 sm:px-6 lg:px-10">
        {/* Header */}
        <div className="mb-10 max-w-2xl sm:mb-14">
          <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
            What we do
          </span>
          <h2 className="text-balance text-[1.75rem] font-extrabold leading-tight tracking-[-0.01em] text-[#1A0A5E] sm:text-4xl lg:text-[2.85rem]">
            Laundry, cleaning and fumigation — one number to call
          </h2>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-slate-600 sm:text-base">
            Four services, one crew, one bill. Every one comes with a price agreed upfront and a
            receipt when it is done.
          </p>
        </div>

        {/* Services */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:gap-6">
          {SERVICES.map((service) => {
            const Icon = service.icon;
            return (
              <article
                key={service.id}
                className="group flex flex-col overflow-hidden rounded-3xl bg-white shadow-[0_18px_50px_rgba(15,23,42,0.08)] ring-1 ring-slate-900/[0.04] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_28px_70px_rgba(26,10,94,0.14)]"
              >
                <div className="relative h-44 overflow-hidden bg-slate-100 sm:h-56">
                  <AppImage
                    src={service.image}
                    alt={service.imageAlt || service.title}
                    fill
                    className="object-cover transition-transform duration-700 group-hover:scale-[1.05]"
                    style={{ objectFit: 'cover', objectPosition: service.imagePosition }}
                    sizes="(max-width: 768px) 100vw, 50vw"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0630]/55 via-transparent to-transparent" />
                  {/* The badge sits on the photo, so it needs a shadow to hold against any image. */}
                  <div
                    className="absolute left-4 top-4 flex h-11 w-11 items-center justify-center rounded-2xl shadow-lg ring-2 ring-white/80"
                    style={{ backgroundColor: service.accent }}
                  >
                    <Icon size={20} className="text-white" />
                  </div>
                  <span className="absolute bottom-4 left-4 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#1A0A5E] backdrop-blur-sm">
                    {service.subtitle}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-5 sm:p-6">
                  <h3 className="text-xl font-extrabold tracking-[-0.01em] text-[#1A0A5E]">
                    {service.title}
                  </h3>
                  <p className="mt-2 flex-1 text-[0.92rem] leading-relaxed text-slate-600">
                    {service.description}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {service.tags.map((tag) => (
                      <span
                        key={`${service.id}-tag-${tag}`}
                        className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                    <span className="text-[15px] font-extrabold" style={{ color: service.accent }}>
                      {service.price}
                    </span>
                    <Link
                      href="/customer/signup"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A0A5E] px-4 py-2.5 text-[13px] font-bold text-white transition-all group-hover:gap-2.5 hover:bg-[#2D1B8E]"
                    >
                      Book now
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

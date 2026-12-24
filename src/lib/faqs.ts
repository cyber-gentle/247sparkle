/**
 * Public FAQ content, shared by the homepage FAQ section and the /faqs page.
 *
 * Every answer here describes how the platform actually works: prices come
 * from the live price list (never hardcoded), timings and windows match the
 * booking flow, and partner/rider terms match the commission constants.
 * Update the answer here and both surfaces stay in step.
 */

export type Faq = {
  id: string;
  question: string;
  answer: string;
  /** Optional link rendered after the answer text. */
  link?: { label: string; href: string };
};

export type FaqGroup = {
  id: string;
  title: string;
  faqs: Faq[];
};

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: 'booking',
    title: 'Booking & payment',
    faqs: [
      {
        id: 'faq-areas',
        question: 'What areas do you serve?',
        answer:
          '247Sparkle currently serves customers in Otukpo, Benue State — laundry pickup and delivery, home cleaning, office cleaning and fumigation.',
      },
      {
        id: 'faq-laundry-cost',
        question: 'What does laundry cost?',
        answer:
          'Laundry is priced per item. Our current price list is published on the Services page, and the price you see when you book is the price you pay — pickup and delivery are included. Home pickup is for orders of ₦4,000 or more; there is no minimum if you drop off at a partner shop.',
        link: { label: 'See the live price list', href: '/services#pricing' },
      },
      {
        id: 'faq-how-pay',
        question: 'How do I pay?',
        answer:
          'You pay by card through Paystack at checkout, straight after you place your order. You get a receipt, and nothing is added at the door.',
      },
      {
        id: 'faq-when',
        question: 'When do you pick up and deliver?',
        answer:
          'You choose the pickup date and a time window — morning (9:00–12:00), afternoon (13:00–16:00) or late afternoon (16:00–18:00). If you drop off at a partner location instead, you choose the date you want your items back.',
      },
      {
        id: 'faq-cancel-refund',
        question: 'Can I cancel an order or get a refund?',
        answer:
          'You can request a cancellation or refund from your order page until your items are collected. Once we have your items, or our team has started work at your property, the order cannot be cancelled or refunded. If we cannot carry out the service, we refund you within 3–5 working days. If something is wrong with a finished order, report it from your order page.',
        link: { label: 'Read the Payment & Refund Terms', href: '/policies#payment-refund' },
      },
    ],
  },
  {
    id: 'services',
    title: 'Laundry, cleaning & fumigation',
    faqs: [
      {
        id: 'faq-who-cleans',
        question: 'Who cleans my clothes?',
        answer:
          "Laundry orders are fulfilled by approved laundry partner shops in our network. Every shop is verified before it can receive orders: its CAC registration is checked, and the owner's identity is confirmed with a NIN match and a live selfie.",
      },
      {
        id: 'faq-items-safety',
        question: 'What happens if something is damaged or lost?',
        answer:
          'Items in our care are covered by our insurance policy, subject to its terms. Report the problem from your order page once the order is finished, or call or message us on WhatsApp, and we will handle the claim with you.',
      },
      {
        id: 'faq-fumigation-cert',
        question: 'Is fumigation certified?',
        answer:
          'Yes. When a fumigation order is completed, a certificate is issued for the property and can be verified online with its certificate number.',
        link: { label: 'Verify a certificate', href: '/verify' },
      },
      {
        id: 'faq-business',
        question: 'Do you clean offices and commercial spaces?',
        answer:
          'Yes. We offer one-time and scheduled office cleaning, plus office and commercial fumigation. Tell us about your space on the Business Solutions page and we will send a quote.',
        link: { label: 'Request a business quote', href: '/business-solutions#quote' },
      },
    ],
  },
  {
    id: 'accounts-partners',
    title: 'Accounts & partners',
    faqs: [
      {
        id: 'faq-account',
        question: 'What do I need to create an account?',
        answer:
          'Your name, email address, a valid Nigerian mobile number and a password. Each person can hold one 247Sparkle account, whatever they use it for.',
      },
      {
        id: 'faq-laundry-partner',
        question: 'How do I become a laundry partner?',
        answer:
          'Apply with your business details: business name, CAC registration number, shop address in Otukpo and opening hours, plus the owner’s NIN and a live selfie for identity verification. Every application is reviewed before orders are sent your way.',
        link: { label: 'Apply as a laundry partner', href: '/partner/signup' },
      },
      {
        id: 'faq-rider',
        question: 'How do I earn as a delivery rider?',
        answer:
          'Riders earn ₦200 for every completed trip; collecting an order and returning it are two trips. Apply with your details, a valid NIN and a live selfie. Once approved, go on duty when it suits you and request withdrawals to your bank from your rider portal.',
        link: { label: 'Apply as a rider', href: '/rider/signup' },
      },
    ],
  },
];

/** Flat list of every FAQ, in display order. */
export const ALL_FAQS: Faq[] = FAQ_GROUPS.flatMap((group) => group.faqs);

/** The short list shown on the homepage before linking to /faqs. */
export const HOMEPAGE_FAQS: Faq[] = [
  ALL_FAQS.find((f) => f.id === 'faq-areas')!,
  ALL_FAQS.find((f) => f.id === 'faq-laundry-cost')!,
  ALL_FAQS.find((f) => f.id === 'faq-who-cleans')!,
  ALL_FAQS.find((f) => f.id === 'faq-how-pay')!,
  ALL_FAQS.find((f) => f.id === 'faq-cancel-refund')!,
];

import React from 'react';
import { MapPin, PackageCheck, Phone, Store } from 'lucide-react';
import type { DropoffStage } from '@/lib/customer-order-status';

interface Shop {
  businessName: string;
  address: string;
  phone: string | null;
  openingTime: string | null;
  closingTime: string | null;
}

/**
 * Where a drop-off customer takes their items, and collects them from.
 *
 * The shop only appears once it has accepted the order. Before that the page
 * says we are still confirming one, rather than showing an address that may
 * change if the shop declines.
 */
export default function DropoffShop({
  shop,
  paid,
  stage,
}: {
  shop: Shop | null;
  paid: boolean;
  stage?: DropoffStage | null;
}) {
  if (!paid) return null;
  // Nothing left to do once they have their items.
  if (stage === 'COLLECTED') return null;
  const ready = stage === 'READY_TO_COLLECT';

  const phone = shop?.phone?.trim();
  const dialNumber = phone?.replace(/[^\d+]/g, '');
  const hours =
    shop?.openingTime && shop.closingTime ? `${shop.openingTime} to ${shop.closingTime}` : null;

  return (
    <section
      className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm"
      aria-labelledby="dropoff-shop-heading"
    >
      <h3 id="dropoff-shop-heading" className="text-lg font-bold text-[#1A0A5E]">
        {ready ? 'Your items are ready to collect' : 'Your drop-off shop'}
      </h3>

      {shop ? (
        <>
          <div className="mt-4 flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A0A5E]/10 text-[#1A0A5E]">
              {ready ? (
                <PackageCheck size={20} aria-hidden="true" />
              ) : (
                <Store size={20} aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-[#1A0A5E]">{shop.businessName}</p>
              <p className="mt-1 flex items-start gap-1.5 text-sm text-gray-600">
                <MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                {shop.address}
              </p>
              {hours && <p className="mt-1 text-sm text-gray-600">Open {hours}</p>}
              {phone && <p className="mt-1 text-sm text-gray-600">{phone}</p>}
            </div>
          </div>
          <p className="mt-4 text-sm text-gray-600">
            {ready
              ? 'Collect them from this shop and give your order number.'
              : stage === 'RECEIVED'
                ? 'The shop has your items and is cleaning them. We email you when they are ready to collect from the same shop.'
                : 'Bring your items here and give your order number. We email you when the shop has received them, and again when they are ready to collect from the same shop.'}
          </p>
          {phone && dialNumber && (
            <a
              href={`tel:${dialNumber}`}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1A0A5E] px-4 text-sm font-semibold text-white hover:bg-[#120843]"
            >
              <Phone size={16} aria-hidden="true" /> Call the shop
            </a>
          )}
        </>
      ) : (
        <p className="mt-3 text-sm text-gray-600">
          We are confirming a shop for your order. Please wait until we email you where to take your
          items.
        </p>
      )}
    </section>
  );
}

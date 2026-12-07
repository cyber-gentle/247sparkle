import React from 'react';
import { Phone, UserRound } from 'lucide-react';

export default function RiderContact({
  rider,
}: {
  rider?: { fullName: string; phone: string | null } | null;
}) {
  if (!rider) return null;
  const phone = rider.phone?.trim();
  const dialNumber = phone?.replace(/[^\d+]/g, '');

  return (
    <section
      className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm"
      aria-labelledby="rider-contact-heading"
    >
      <h3 id="rider-contact-heading" className="text-lg font-bold text-[#1A0A5E]">
        Your rider
      </h3>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1A0A5E]/10 text-[#1A0A5E]">
            <UserRound size={20} aria-hidden="true" />
          </span>
          <div>
            <p className="font-semibold text-[#1A0A5E]">{rider.fullName}</p>
            {phone ? (
              <p className="text-sm text-gray-600">{phone}</p>
            ) : (
              <p className="text-sm text-gray-500">Phone number unavailable</p>
            )}
          </div>
        </div>
        {phone && dialNumber && (
          <a
            href={`tel:${dialNumber}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1A0A5E] px-4 text-sm font-semibold text-white hover:bg-[#120843]"
          >
            <Phone size={16} aria-hidden="true" /> Call rider
          </a>
        )}
      </div>
    </section>
  );
}

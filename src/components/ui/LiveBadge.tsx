'use client';

import { Loader } from 'lucide-react';

/**
 * "Updated just now" indicator shown next to screen headings. Reassures users
 * that data is live without requiring them to press refresh.
 */
export default function LiveBadge({
  lastUpdated,
  isRefreshing,
}: {
  lastUpdated: Date | null;
  isRefreshing?: boolean;
}) {
  let label = 'Live';
  if (isRefreshing) label = 'Updating…';
  else if (lastUpdated) {
    const seconds = Math.max(0, Math.round((Date.now() - lastUpdated.getTime()) / 1000));
    label = seconds < 30 ? 'Updated just now' : `Updated ${Math.round(seconds / 60)}m ago`;
  }

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-slate-500">
      {isRefreshing ? (
        <Loader size={11} className="animate-spin" aria-hidden="true" />
      ) : (
        <span className="h-1.5 w-1.5 rounded-full bg-green-500" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

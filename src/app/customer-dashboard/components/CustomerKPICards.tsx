import React from 'react';
import { Package, Clock, CheckCircle2 } from 'lucide-react';

interface CustomerKPICardsProps {
  totalOrders?: number;
  activeOrders?: number;
  completedOrders?: number;
  isLoading?: boolean;
}

export default function CustomerKPICards({
  totalOrders = 0,
  activeOrders = 0,
  completedOrders = 0,
  isLoading = false,
}: CustomerKPICardsProps) {
  const cards = [
    {
      label: 'Total orders',
      value: totalOrders,
      icon: Package,
      color: 'bg-[#1A0A5E]/10 text-[#1A0A5E]',
    },
    {
      label: 'In progress',
      value: activeOrders,
      icon: Clock,
      color: 'bg-[#F5C200]/20 text-[#715700]',
    },
    {
      label: 'Completed',
      value: completedOrders,
      icon: CheckCircle2,
      color: 'bg-emerald-50 text-emerald-700',
    },
  ];
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {cards.map(({ label, value, icon: Icon, color }) => (
        <div
          key={label}
          className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-5"
        >
          <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ${color}`}>
            <Icon size={18} aria-hidden="true" />
          </div>
          <div className="text-xl font-extrabold tabular-nums text-[#1A0A5E] sm:text-2xl">
            {isLoading ? '–' : value}
          </div>
          <div className="mt-1 text-[11px] font-medium leading-tight text-slate-600 sm:text-sm">
            {label}
          </div>
        </div>
      ))}
    </div>
  );
}

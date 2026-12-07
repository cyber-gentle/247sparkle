import React from 'react';
import { Clock, Circle } from 'lucide-react';
import CustomerOrderStatusBadge from '@/components/ui/CustomerOrderStatusBadge';
import { getCustomerOrderStatus } from '@/lib/customer-order-status';

export default function CustomerOrderProgress({
  status,
  serviceType,
}: {
  status: string;
  serviceType: string;
}) {
  const category = getCustomerOrderStatus(status, serviceType);
  if (category !== 'IN_PROGRESS') {
    return <CustomerOrderStatusBadge status={status} serviceType={serviceType} />;
  }
  const destination = serviceType.toUpperCase() === 'FUMIGATION' ? 'Completed' : 'Delivered';
  return (
    <ol aria-label="Order progress" className="space-y-4">
      <li
        aria-current="step"
        className="flex items-center gap-3 text-sm font-semibold text-[#1A0A5E]"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1A0A5E] text-white">
          <Clock size={17} aria-hidden="true" />
        </span>
        <span>In progress</span>
        <span className="ml-auto rounded-full bg-[#F5C200]/20 px-2.5 py-1 text-xs font-semibold text-[#604b00]">
          Current
        </span>
      </li>
      <li className="flex items-center gap-3 text-sm font-medium text-slate-500">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <Circle size={17} aria-hidden="true" />
        </span>
        <span>{destination}</span>
        <span className="ml-auto text-xs text-slate-500">Next</span>
      </li>
    </ol>
  );
}

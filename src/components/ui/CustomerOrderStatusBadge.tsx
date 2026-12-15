import React from 'react';
import { CUSTOMER_ORDER_STATUS_LABELS, getCustomerOrderStatus } from '@/lib/customer-order-status';

export default function CustomerOrderStatusBadge({
  status,
  serviceType,
}: {
  status: string;
  serviceType?: string;
}) {
  const category = getCustomerOrderStatus(status, serviceType);
  const color =
    category === 'DELIVERED' || category === 'COLLECTED' || category === 'COMPLETED'
      ? 'bg-emerald-50 text-emerald-800'
      : category === 'CANCELLED'
        ? 'bg-red-50 text-red-800'
        : category === 'UNKNOWN'
          ? 'bg-slate-100 text-slate-700'
          : 'bg-[#F5C200]/20 text-[#604b00]';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${color}`}
    >
      {CUSTOMER_ORDER_STATUS_LABELS[category]}
    </span>
  );
}

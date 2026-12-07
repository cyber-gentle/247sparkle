import React from 'react';
import { ClipboardCheck, Sparkles, Check } from 'lucide-react';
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

  const current = ['PENDING', 'PAID_UNASSIGNED'].includes(status.toUpperCase()) ? 0 : 1;
  const stages = [
    { label: 'Order placed', icon: ClipboardCheck },
    { label: 'In progress', icon: Sparkles },
    { label: serviceType.toUpperCase() === 'FUMIGATION' ? 'Completed' : 'Delivered', icon: Check },
  ];

  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="absolute left-[16.67%] right-[16.67%] top-5 h-0.5 bg-slate-200"
      />
      <span
        aria-hidden="true"
        className={`absolute left-[16.67%] top-5 h-0.5 bg-[#1A0A5E] ${current > 0 ? 'w-1/3' : 'w-0'}`}
      />
      <ol aria-label="Order progress" className="relative grid grid-cols-3 gap-1">
        {stages.map(({ label, icon: Icon }, index) => {
          const active = index === current;
          const reached = index <= current;
          return (
            <li
              key={label}
              aria-current={active ? 'step' : undefined}
              className="relative flex min-w-0 flex-col items-center text-center"
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full border-2 ${reached ? 'border-[#1A0A5E] bg-[#1A0A5E] text-white' : 'border-slate-200 bg-white text-slate-400'} ${active ? 'ring-4 ring-[#F5C200]/30' : ''}`}
              >
                <Icon size={18} aria-hidden="true" />
              </span>
              <span
                className={`mt-2 text-xs font-semibold leading-tight ${reached ? 'text-[#1A0A5E]' : 'text-slate-500'}`}
              >
                {label}
              </span>
              {active && (
                <span className="mt-1 text-[10px] font-semibold text-[#715700]">Current</span>
              )}
              {index > current && <span className="sr-only">Upcoming</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

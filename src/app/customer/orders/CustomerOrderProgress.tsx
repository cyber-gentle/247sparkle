import React from 'react';
import {
  ClipboardCheck,
  WashingMachine,
  ShieldCheck,
  Check,
  PackageCheck,
  Store,
} from 'lucide-react';
import CustomerOrderStatusBadge from '@/components/ui/CustomerOrderStatusBadge';
import {
  DROPOFF_STAGES,
  getCustomerOrderStatus,
  type DropoffStage,
} from '@/lib/customer-order-status';

const DROPOFF_STEPS = [
  { label: 'Order placed', icon: ClipboardCheck },
  { label: 'Items received', icon: Store },
  { label: 'Ready to collect', icon: PackageCheck },
  { label: 'Collected', icon: Check },
];

export default function CustomerOrderProgress({
  status,
  serviceType,
  progressStage,
  dropoffStage,
}: {
  status: string;
  serviceType: string;
  progressStage?: 'ORDER_PLACED' | 'IN_PROGRESS' | null;
  /** Set for a drop-off order: the customer takes the items in and collects them. */
  dropoffStage?: DropoffStage | null;
}) {
  const isDropoff = !!dropoffStage;
  const category = getCustomerOrderStatus(status, serviceType);
  if (!isDropoff && category !== 'IN_PROGRESS') {
    return <CustomerOrderStatusBadge status={status} serviceType={serviceType} />;
  }

  const stages = isDropoff
    ? DROPOFF_STEPS
    : [
        { label: 'Order placed', icon: ClipboardCheck },
        {
          label: 'In progress',
          icon: serviceType.toUpperCase() === 'FUMIGATION' ? ShieldCheck : WashingMachine,
        },
        {
          label: serviceType.toUpperCase() === 'FUMIGATION' ? 'Completed' : 'Delivered',
          icon: Check,
        },
      ];

  const current = isDropoff
    ? DROPOFF_STAGES.indexOf(dropoffStage)
    : progressStage === 'ORDER_PLACED' ||
        (!progressStage && ['PENDING', 'PAID_UNASSIGNED'].includes(status.toUpperCase()))
      ? 0
      : 1;

  // The track runs between the centres of the first and last step. Each step
  // owns an equal column, so its centre is half a column in from the edge.
  const columns = stages.length;
  const edge = 50 / columns;
  const filled = (current / (columns - 1)) * (100 - 2 * edge);

  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="absolute top-5 h-0.5 bg-slate-200"
        style={{ left: `${edge}%`, right: `${edge}%` }}
      />
      <span
        aria-hidden="true"
        className="absolute top-5 h-0.5 bg-[#1A0A5E]"
        style={{ left: `${edge}%`, width: `${filled}%` }}
      />
      <ol
        aria-label="Order progress"
        className="relative grid gap-1"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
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
              {index > current && <span className="sr-only">Upcoming</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

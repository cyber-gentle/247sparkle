'use client';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { OrderStatus } from '@/components/ui/StatusBadge';
import CustomerOrderStatusBadge from '@/components/ui/CustomerOrderStatusBadge';
import ServiceBadge, { ServiceType } from '@/components/ui/ServiceBadge';
import { ChevronRight, Loader, Package } from 'lucide-react';
import { toast } from 'sonner';
import { formatOrderNumber } from '@/lib/order-utils';

interface Order {
  id: string;
  orderNumber: string;
  service: ServiceType;
  items: string;
  amount: string;
  date: string;
  status: OrderStatus;
  paymentStatus: OrderStatus;
}

export default function RecentOrdersTable() {
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const fetchOrders = async () => {
      try {
        const response = await fetch('/api/orders');
        if (!response.ok) throw new Error('Failed to fetch orders');
        const result = await response.json();

        // Extract orders array from response
        const ordersArray = result.orders || [];

        const formattedOrders = ordersArray.slice(0, 3).map((order: any) => ({
          id: order.id,
          orderNumber: formatOrderNumber(order.id),
          service: (order.serviceType?.toLowerCase() || 'laundry') as ServiceType,
          items: order.items?.map((i: any) => `${i.itemName} ×${i.quantity}`).join(', ') || 'N/A',
          amount: `₦${(order.totalAmount || 0).toLocaleString()}`,
          date: new Date(order.createdAt).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          }),
          status: (order.status?.toLowerCase() || 'pending') as OrderStatus,
          paymentStatus: (order.paymentStatus?.toLowerCase() || 'unpaid') as OrderStatus,
        }));

        setOrders(formattedOrders);
      } catch (error: any) {
        console.error('Error fetching orders:', error);
        toast.error('Failed to load orders');
        setHasError(true);
      } finally {
        setIsLoading(false);
      }
    };

    fetchOrders();
  }, []);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-card overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-[#1A0A5E]">Recent Orders</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            {isLoading ? 'Loading...' : `Your last ${orders.length} orders`}
          </p>
        </div>
        <Link
          href="/customer/orders"
          className="text-xs font-bold text-[#CC0000] hover:text-[#AA0000] flex items-center gap-1 transition-colors"
        >
          View All
          <ChevronRight size={13} />
        </Link>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader className="animate-spin text-[#1A0A5E]" size={24} />
        </div>
      ) : hasError ? (
        <div role="alert" className="px-5 py-8 text-center text-sm text-slate-600">
          Recent orders could not be loaded. Please refresh to try again.
        </div>
      ) : orders.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-gray-500">No orders yet. Create your first order!</p>
          <Link
            href="/customer/new-order"
            className="text-[#CC0000] font-semibold mt-2 inline-block"
          >
            Place Order
          </Link>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-slate-100 md:hidden">
            {orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/customer/orders/${order.id}`}
                  aria-label={`View details for order ${order.orderNumber}`}
                  className="flex items-center gap-3 px-4 py-4 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#1A0A5E]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1A0A5E]/10 text-[#1A0A5E]">
                    <Package size={19} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-[#1A0A5E]">
                      {order.orderNumber}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">{order.date}</span>
                    <span className="mt-1 block">
                      <ServiceBadge service={order.service} />
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-2">
                    <span className="text-sm font-bold tabular-nums text-[#1A0A5E]">
                      {order.amount}
                    </span>
                    <CustomerOrderStatusBadge status={order.status} serviceType={order.service} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="text-left px-5 py-3 text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
                    Order
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
                    Service
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-gray-400 uppercase tracking-wide hidden md:table-cell">
                    Items
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
                    Amount
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-gray-400 uppercase tracking-wide hidden sm:table-cell">
                    Date
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    onMouseEnter={() => setHoveredRow(order.id)}
                    onMouseLeave={() => setHoveredRow(null)}
                    className={`relative cursor-pointer border-b border-gray-50 transition-colors focus-within:bg-gray-50 ${
                      hoveredRow === order.id ? 'bg-gray-50/80' : 'bg-white'
                    }`}
                  >
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/customer/orders/${order.id}`}
                        aria-label={`View details for order ${order.orderNumber}`}
                        className="text-xs font-bold text-[#1A0A5E] font-mono-nums underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1A0A5E] after:absolute after:inset-0 after:content-['']"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5">
                      <ServiceBadge service={order.service} />
                    </td>
                    <td className="px-4 py-3.5 hidden md:table-cell">
                      <span className="text-xs text-gray-500 line-clamp-1 max-w-[200px]">
                        {order.items}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="text-sm font-bold text-[#1A0A5E] font-mono-nums">
                        {order.amount}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 hidden sm:table-cell">
                      <span className="text-xs text-gray-500">{order.date}</span>
                    </td>
                    <td className="px-4 py-3.5">
                      <CustomerOrderStatusBadge status={order.status} serviceType={order.service} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

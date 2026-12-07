'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Package,
  Calendar,
  MapPin,
  Phone,
  Mail,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Truck,
  Sparkles,
  Home,
  Building2,
  Shield,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatOrderNumber } from '@/lib/order-utils';

interface OrderDetails {
  id: string;
  serviceType: string;
  status: string;
  paymentStatus: string;
  paystackReference?: string | null;
  totalAmount: number;
  createdAt: string;
  pickupAddress?: string;
  deliveryAddress?: string;
  scheduledDate?: string;
  scheduledTime?: string;
  items?: Array<{
    itemName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    isWhiteGroup: boolean;
  }>;
  rider?: {
    id: string;
    phone?: string;
    fullName?: string;
    latitude?: number | null;
    longitude?: number | null;
    lastLocationUpdate?: string | null;
  };
  certificate?: {
    certificateNumber: string;
    issuedAt: string;
  };
}

export default function CustomerOrderDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const [order, setOrder] = useState<OrderDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [orderId, setOrderId] = useState<string>('');
  const [isPaying, setIsPaying] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  // Guards against double verification (React strict mode re-runs effects).
  const verifyAttempted = useRef(false);

  useEffect(() => {
    params.then((p) => {
      setOrderId(p.id);
      fetchOrderDetails(p.id);
    });
  }, [params]);

  // Poll while the order is actively moving (rider en route in either
  // direction): a refresh keeps the status timeline live without a socket
  // server. Terminal and pre-payment states stop the polling.
  const isActive =
    order?.status === 'RIDER_ASSIGNED' ||
    order?.status === 'PICKED_UP' ||
    order?.status === 'IN_CLEANING' ||
    order?.status === 'OUT_FOR_DELIVERY' ||
    order?.status === 'SCHEDULED' ||
    order?.status === 'IN_PROGRESS';

  useEffect(() => {
    if (!orderId || !isActive) return;

    const interval = setInterval(() => {
      fetchOrderDetails(orderId);
    }, 15_000);

    return () => clearInterval(interval);
  }, [orderId, isActive]);

  const fetchOrderDetails = async (id: string) => {
    try {
      const response = await fetch(`/api/orders/${id}`, {
        credentials: 'include',
      });

      if (!response.ok) {
        if (response.status === 401) {
          router.push('/customer/login');
          return;
        }
        if (response.status === 404) {
          toast.error('Order not found');
          router.push('/customer/orders');
          return;
        }
        throw new Error('Failed to fetch order details');
      }

      const data = await response.json();
      setOrder(data.order);
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order details');
    } finally {
      setIsLoading(false);
    }
  };

  // Paystack's callback_url lands the customer back here with ?payment=return.
  // Close the payment loop client-side by verifying the transaction — the
  // webhook may be unreachable in local deployments.
  const verifyReturnedPayment = async (reference: string) => {
    setIsVerifying(true);
    try {
      const response = await fetch(`/api/payment/verify/${reference}`, {
        method: 'POST',
        credentials: 'include',
      });

      if (response.ok) {
        toast.success('Payment confirmed — thank you!');
      } else {
        // The webhook remains the source of truth; this is not a hard failure
        // for the customer, so keep the message calm.
        toast.info('We are still confirming your payment. This page will update shortly.');
      }
    } catch {
      toast.error('Could not reach the payment verification service.');
    } finally {
      setIsVerifying(false);
      // Strip ?payment=return so refreshes don't re-trigger verification.
      window.history.replaceState(null, '', `/customer/orders/${orderId}`);
      await fetchOrderDetails(orderId);
    }
  };

  useEffect(() => {
    if (!order || verifyAttempted.current) return;

    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('payment') === 'return') {
      verifyAttempted.current = true;
      if (order.paymentStatus === 'PAID') {
        toast.success('Payment confirmed — thank you!');
        window.history.replaceState(null, '', `/customer/orders/${orderId}`);
      } else {
        const ref =
          searchParams.get('reference') || searchParams.get('trxref') || order.paystackReference;
        if (ref) {
          verifyReturnedPayment(ref);
        } else {
          window.history.replaceState(null, '', `/customer/orders/${orderId}`);
        }
      }
    }
  }, [order, orderId]);

  // (Re-)initialize payment for an unpaid order: covers both failed initial
  // initialization and abandoned checkouts.
  const handlePayNow = async () => {
    if (!order) return;
    setIsPaying(true);
    try {
      const response = await fetch(`/api/orders/${order.id}/pay`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409) {
          toast.info('This order is already paid.');
          fetchOrderDetails(order.id);
        } else {
          throw new Error(data.error || 'Failed to start payment');
        }
        return;
      }

      window.location.href = data.paymentUrl;
    } catch (error: any) {
      toast.error(error.message || 'Failed to start payment');
    } finally {
      setIsPaying(false);
    }
  };

  const getServiceIcon = (type: string) => {
    const icons: Record<string, any> = {
      LAUNDRY: Package,
      HOME_CLEANING: Home,
      OFFICE_CLEANING: Building2,
      FUMIGATION: Shield,
    };
    return icons[type] || Package;
  };

  const getServiceLabel = (type: string) => {
    const labels: Record<string, string> = {
      LAUNDRY: 'Laundry Service',
      HOME_CLEANING: 'Home Cleaning',
      OFFICE_CLEANING: 'Office Cleaning',
      FUMIGATION: 'Fumigation Service',
    };
    return labels[type] || type;
  };

  const getStatusSteps = (status: string, serviceType: string) => {
    if (serviceType === 'FUMIGATION') {
      return [
        { key: 'PENDING', label: 'Order Placed', icon: CheckCircle2 },
        { key: 'SCHEDULED', label: 'Scheduled', icon: Calendar },
        { key: 'IN_PROGRESS', label: 'In Progress', icon: Clock },
        { key: 'COMPLETED', label: 'Completed', icon: CheckCircle2 },
      ];
    }

    return [
      { key: 'PENDING', label: 'Order Placed', icon: CheckCircle2 },
      { key: 'RIDER_ASSIGNED', label: 'Rider Assigned', icon: Truck },
      { key: 'PICKED_UP', label: 'Picked Up', icon: Package },
      { key: 'IN_CLEANING', label: 'In Cleaning', icon: Sparkles },
      { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', icon: Truck },
      { key: 'COMPLETED', label: 'Delivered', icon: CheckCircle2 },
    ];
  };

  const getCurrentStepIndex = (status: string, steps: any[]) => {
    const normalizedStatus = status === 'PAID_UNASSIGNED' ? 'PENDING' : status;
    return steps.findIndex((step) => step.key === normalizedStatus);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (isLoading) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-[#1A0A5E]"></div>
          <p className="mt-4 text-gray-600">Loading order details...</p>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10" role="alert">
        <h1 className="text-lg font-bold text-[#1A0A5E]">We couldn’t load this order.</h1>
        <p className="mt-2 text-sm text-slate-600">Please try again or return to your orders.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-11 rounded-xl bg-[#1A0A5E] px-4 text-sm font-semibold text-white"
          >
            Try again
          </button>
          <Link
            href="/customer/orders"
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-[#1A0A5E]"
          >
            Back to orders
          </Link>
        </div>
      </main>
    );
  }

  const ServiceIcon = getServiceIcon(order.serviceType);
  const steps = getStatusSteps(order.status, order.serviceType);
  const currentStep = getCurrentStepIndex(order.status, steps);

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-[#F5C200]/10">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-14 lg:top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link
              href="/customer/orders"
              aria-label="Back to orders"
              className="flex h-11 w-11 -ml-2 items-center justify-center rounded-lg text-gray-600 hover:text-[#1A0A5E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1A0A5E]"
            >
              <ArrowLeft size={20} />
            </Link>
            <h1 className="text-xl font-bold text-[#1A0A5E]">Order Details</h1>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8">
        {/* Order Header Card */}
        <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 sm:w-16 sm:h-16 shrink-0 rounded-xl bg-[#1A0A5E] flex items-center justify-center">
                <ServiceIcon size={25} className="text-white" />
              </div>
              <div>
                <h2 className="text-lg sm:text-2xl font-bold text-[#1A0A5E]">
                  {getServiceLabel(order.serviceType)}
                </h2>
                <p className="text-sm text-gray-500">{formatOrderNumber(order.id)}</p>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xl sm:text-3xl font-bold tabular-nums text-[#1A0A5E]">
                ₦{order.totalAmount.toLocaleString()}
              </div>
              <div className="text-sm text-gray-500 mt-1">
                {order.paymentStatus === 'PAID' ? (
                  <span className="text-green-600 font-semibold">✓ Paid</span>
                ) : isVerifying ? (
                  <span className="text-blue-600 font-semibold flex items-center gap-1.5 justify-end">
                    <Loader2 size={14} className="animate-spin" /> Verifying payment...
                  </span>
                ) : (
                  <span className="text-yellow-600 font-semibold">⏳ {order.paymentStatus}</span>
                )}
              </div>
              {order.paymentStatus === 'UNPAID' && !isVerifying && (
                <button
                  onClick={handlePayNow}
                  disabled={isPaying}
                  className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#1A0A5E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#120843] disabled:opacity-50"
                >
                  {isPaying ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Starting payment...
                    </>
                  ) : (
                    <>
                      <CreditCard size={16} /> Complete Payment
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="text-sm text-gray-600">
            <Calendar size={14} className="inline mr-2" />
            Placed on {formatDate(order.createdAt)}
          </div>
        </div>

        {/* Status is shown from the order record; stages are illustrative, not a timestamped history. */}
        <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm">
          <h3 className="text-lg font-bold text-[#1A0A5E]">Order status</h3>
          {order.status === 'COMPLETED' ? (
            <div className="mt-4 flex items-center gap-3 text-sm font-semibold text-[#1A0A5E]">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1A0A5E] text-white">
                <CheckCircle2 size={18} aria-hidden="true" />
              </span>
              {order.serviceType === 'FUMIGATION' ? 'Completed' : 'Delivered'}
            </div>
          ) : (
            <p className="mt-2 text-sm font-semibold text-[#1A0A5E]">
              {order.status.replace(/_/g, ' ')}
            </p>
          )}
          {order.status !== 'COMPLETED' && currentStep >= 0 && (
            <ol aria-label="Order progress" className="mt-5 space-y-3">
              {steps.map((step, index) => {
                const Icon = step.icon;
                const reached = index <= currentStep;
                return (
                  <li
                    key={step.key}
                    className={`flex items-center gap-3 text-sm ${reached ? 'font-semibold text-[#1A0A5E]' : 'text-slate-500'}`}
                    aria-current={index === currentStep ? 'step' : undefined}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${reached ? 'bg-[#1A0A5E] text-white' : 'bg-slate-100 text-slate-500'}`}
                    >
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    {step.label}
                    {index === currentStep && (
                      <span className="ml-auto rounded-full bg-[#F5C200]/20 px-2.5 py-1 text-xs font-bold text-[#604b00]">
                        Current
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Order Items */}
        {order.items && order.items.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm">
            <h3 className="text-lg font-bold text-[#1A0A5E] mb-4">Order Items</h3>
            <div className="space-y-3">
              {order.items.map((item, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between py-3 border-b border-gray-100 last:border-0"
                >
                  <div className="flex-1">
                    <p className="font-semibold text-[#1A0A5E]">
                      {item.itemName}
                      {item.isWhiteGroup && (
                        <span className="ml-2 text-xs bg-blue-100 text-blue-800 px-2 py-0.5 rounded">
                          White
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-gray-500">
                      Quantity: {item.quantity} × ₦{item.unitPrice.toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-[#1A0A5E]">₦{item.subtotal.toLocaleString()}</p>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between pt-3 border-t-2 border-gray-200">
                <p className="text-lg font-bold text-[#1A0A5E]">Total</p>
                <p className="text-2xl font-bold text-[#1A0A5E]">
                  ₦{order.totalAmount.toLocaleString()}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Delivery Information */}
        {(order.pickupAddress || order.deliveryAddress) && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm">
            <h3 className="text-lg font-bold text-[#1A0A5E] mb-4">Delivery Information</h3>
            <div className="space-y-4">
              {order.pickupAddress && (
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-1">
                    <MapPin size={16} className="text-[#1A0A5E]" />
                    Pickup Address
                  </div>
                  <p className="text-gray-600 ml-6">{order.pickupAddress}</p>
                </div>
              )}
              {order.deliveryAddress && (
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-1">
                    <MapPin size={16} className="text-[#1A0A5E]" />
                    Delivery Address
                  </div>
                  <p className="text-gray-600 ml-6">{order.deliveryAddress}</p>
                </div>
              )}
              {order.scheduledDate && (
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-1">
                    <Calendar size={16} className="text-[#1A0A5E]" />
                    Scheduled Date
                  </div>
                  <p className="text-gray-600 ml-6">
                    {formatDate(order.scheduledDate)}
                    {order.scheduledTime && ` at ${order.scheduledTime}`}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Certificate */}
        {order.certificate && (
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-2xl border-2 border-green-200 p-5 sm:p-8 mb-6">
            <div className="flex items-center gap-3 mb-3">
              <Shield size={24} className="text-green-600" />
              <h3 className="text-lg font-bold text-green-900">Fumigation Certificate Issued</h3>
            </div>
            <p className="text-sm text-gray-700 mb-2">
              Certificate Number:{' '}
              <span className="font-bold">{order.certificate.certificateNumber}</span>
            </p>
            <p className="text-sm text-gray-700 mb-4">
              Issued on: {formatDate(order.certificate.issuedAt)}
            </p>
            <Link
              href={`/verify?number=${order.certificate.certificateNumber}`}
              className="inline-block rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700"
            >
              Verify Certificate
            </Link>
          </div>
        )}

        {/* Rider Information */}
        {order.rider && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 shadow-sm">
            <h3 className="text-lg font-bold text-[#1A0A5E] mb-4">Rider Information</h3>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-[#1A0A5E] flex items-center justify-center text-white font-bold">
                {order.rider.fullName?.[0] || 'R'}
              </div>
              <div className="flex-1">
                <p className="font-semibold text-[#1A0A5E]">
                  {order.rider.fullName || 'Assigned Rider'}
                </p>
                {order.rider.phone && (
                  <p className="text-sm text-gray-600">
                    <Phone size={12} className="inline mr-1" />
                    {order.rider.phone}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Package,
  Calendar,
  MapPin,
  CreditCard,
  Loader2,
  Home,
  Building2,
  Shield,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatOrderNumber } from '@/lib/order-utils';
import CustomerOrderProgress from '../CustomerOrderProgress';
import RiderContact from '../RiderContact';

interface OrderDetails {
  id: string;
  serviceType: string;
  status: string;
  progressStage?: 'ORDER_PLACED' | 'IN_PROGRESS' | null;
  paymentStatus: string;
  paystackReference?: string | null;
  totalAmount: number;
  createdAt: string;
  pickupAddress?: string;
  deliveryAddress?: string;
  /** True when this order's pickup address is already in the customer's saved list. */
  addressSaved?: boolean;
  savedAddressLabel?: string | null;
  scheduledDate?: string;
  scheduledTime?: string;
  items?: Array<{
    itemName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    isWhiteGroup: boolean;
  }>;
  rider?: { fullName: string; phone: string | null } | null;
  certificate?: {
    certificateNumber: string;
    issuedAt: string;
  };
  cancellation?: {
    id: string;
    type: string;
    status: string;
    reason: string;
    adminNote?: string | null;
    createdAt: string;
  } | null;
}

export default function CustomerOrderDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const [order, setOrder] = useState<OrderDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [orderId, setOrderId] = useState<string>('');
  const [isPaying, setIsPaying] = useState(false);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelType, setCancelType] = useState<'CANCEL' | 'REFUND'>('CANCEL');
  const [cancelReason, setCancelReason] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  // The "keep this address" offer: hidden once saved, skipped, or already saved.
  const [addressPromptDismissed, setAddressPromptDismissed] = useState(false);
  const [addressLabel, setAddressLabel] = useState('');
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  // Guards against double verification (React strict mode re-runs effects).
  const verifyAttempted = useRef(false);

  useEffect(() => {
    params.then((p) => {
      setOrderId(p.id);
      fetchOrderDetails(p.id);
    });
  }, [params]);

  // Refresh the order status and assigned contact while the order is active.
  const isActive = order?.status === 'IN_PROGRESS';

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
      // Seed the address-name field once, so the customer is asked once and
      // their edit is never overwritten by the 15s refresh.
      if (data.order?.pickupAddress) {
        setAddressLabel((current) => current || data.order.pickupAddress);
      }
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order details');
    } finally {
      setIsLoading(false);
    }
  };

  const submitCancellation = async () => {
    if (cancelReason.trim().length < 10) {
      toast.error('Please tell us a little more about the reason');
      return;
    }
    setSubmittingRequest(true);
    try {
      const response = await fetch(`/api/orders/${orderId}/cancellation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: cancelType, reason: cancelReason.trim() }),
      });
      const data = await response.json();
      if (!response.ok) {
        toast.error(data.error ?? 'Could not send your request');
        return;
      }
      toast.success('Request sent — our team will review it');
      setShowCancelForm(false);
      setCancelReason('');
      if (orderId) fetchOrderDetails(orderId);
    } catch {
      toast.error('Network error');
    } finally {
      setSubmittingRequest(false);
    }
  };

  const canRequestChange =
    order &&
    order.status !== 'Delivered' &&
    order.status !== 'Completed' &&
    order.status !== 'Cancelled';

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

  const saveAddressForLater = async () => {
    if (!order) return;
    const address = order.pickupAddress || order.deliveryAddress;
    if (!address) return;

    const trimmedLabel = addressLabel.trim();
    if (!trimmedLabel) {
      toast.error('Give the address a name, or skip.');
      return;
    }
    if (trimmedLabel.length > 30) {
      toast.error('Keep the name under 30 characters.');
      return;
    }

    setIsSavingAddress(true);
    try {
      const response = await fetch('/api/customer/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ label: trimmedLabel, address }),
      });
      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        toast.success(`Saved as "${trimmedLabel}"`);
        setAddressPromptDismissed(true);
        setOrder((current) =>
          current ? { ...current, addressSaved: true, savedAddressLabel: trimmedLabel } : current
        );
      } else if (response.status === 409) {
        setAddressPromptDismissed(true);
      } else {
        throw new Error(data.error || 'Could not save the address');
      }
    } catch (error: any) {
      toast.error(error.message || 'Could not save the address');
    } finally {
      setIsSavingAddress(false);
    }
  };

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

        <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm">
          <h3 className="text-lg font-bold text-[#1A0A5E]">Order status</h3>
          <div className="mt-4">
            <CustomerOrderProgress
              status={order.status}
              serviceType={order.serviceType}
              progressStage={order.progressStage}
            />
          </div>
        </div>

        {/* Keep this address? — the customer decides, we never save silently. */}
        {order.pickupAddress && !order.addressSaved && !addressPromptDismissed && (
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 mb-4 sm:mb-6 shadow-sm">
            <h3 className="text-lg font-bold text-[#1A0A5E]">Keep this address for next time?</h3>
            <p className="mt-1 text-sm text-gray-600">
              We can save it so your next booking is one tap. You decide — nothing is saved unless
              you ask.
            </p>
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-gray-700">
              <MapPin size={16} className="shrink-0 text-[#1A0A5E]" />
              <span className="min-w-0 break-words">{order.pickupAddress}</span>
            </div>
            <label
              htmlFor="saved-address-label"
              className="mt-4 block text-xs font-bold uppercase tracking-wide text-slate-600"
            >
              What should we call it?
            </label>
            <input
              id="saved-address-label"
              type="text"
              value={addressLabel}
              onChange={(event) => setAddressLabel(event.target.value)}
              maxLength={30}
              placeholder="Home, Office, Mum's place…"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-[#1A0A5E] focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
            />
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={saveAddressForLater}
                disabled={isSavingAddress}
                className="min-h-11 flex-1 rounded-xl bg-[#1A0A5E] px-4 text-sm font-bold text-white disabled:opacity-60"
              >
                {isSavingAddress ? 'Saving…' : 'Save address'}
              </button>
              <button
                type="button"
                onClick={() => setAddressPromptDismissed(true)}
                className="min-h-11 flex-1 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600"
              >
                Not now
              </button>
            </div>
          </div>
        )}

        <RiderContact rider={order.rider} />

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

        {/* Cancellation / refund request */}
        {canRequestChange && (
          <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 sm:p-8">
            {order.cancellation ? (
              <div>
                <h3 className="text-lg font-bold text-[#1A0A5E]">
                  {order.cancellation.type === 'REFUND' ? 'Refund request' : 'Cancellation request'}{' '}
                  received
                </h3>
                <p className="mt-1 text-sm text-gray-600">
                  Status:{' '}
                  <span className="font-semibold">
                    {order.cancellation.status.toLowerCase().replace(/_/g, ' ')}
                  </span>
                </p>
                <p className="mt-2 text-sm text-gray-600">Reason: {order.cancellation.reason}</p>
                {order.cancellation.adminNote && (
                  <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-gray-700">
                    From our team: {order.cancellation.adminNote}
                  </p>
                )}
              </div>
            ) : showCancelForm ? (
              <div>
                <h3 className="text-lg font-bold text-[#1A0A5E]">Request a change</h3>
                <div className="mt-3 flex gap-2">
                  {(['CANCEL', 'REFUND'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setCancelType(type)}
                      className={`min-h-11 rounded-xl border px-3 text-sm font-bold transition ${
                        cancelType === type
                          ? 'border-[#1A0A5E] bg-[#1A0A5E] text-white'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {type === 'CANCEL' ? 'Cancel order' : 'Request refund'}
                    </button>
                  ))}
                </div>
                <label
                  htmlFor="cancel-reason"
                  className="mt-4 block text-xs font-bold uppercase tracking-wide text-slate-600"
                >
                  Reason
                </label>
                <textarea
                  id="cancel-reason"
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="Tell us what happened so we can help quickly"
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1A0A5E]"
                />
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={submitCancellation}
                    disabled={submittingRequest}
                    className="min-h-11 flex-1 rounded-xl bg-[#1A0A5E] px-4 text-sm font-bold text-white disabled:opacity-60"
                  >
                    {submittingRequest ? 'Sending…' : 'Send request'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCancelForm(false)}
                    className="min-h-11 flex-1 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600"
                  >
                    Never mind
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-[#1A0A5E]">Need to change this order?</h3>
                  <p className="mt-1 text-sm text-gray-600">
                    Ask us to cancel it or request a refund.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCancelForm(true)}
                  className="min-h-11 rounded-xl border border-[#1A0A5E] px-4 text-sm font-bold text-[#1A0A5E] hover:bg-[#1A0A5E]/5"
                >
                  Request cancellation or refund
                </button>
              </div>
            )}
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
      </div>
    </main>
  );
}

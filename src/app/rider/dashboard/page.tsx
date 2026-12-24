'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  MapPin,
  Phone,
  Clock,
  ArrowRight,
  Loader,
  AlertCircle,
  User,
  DollarSign,
  LogOut,
  Briefcase,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { describeBooking } from '@/lib/booking-schedule';
import LiveBadge from '@/components/ui/LiveBadge';
import AppLogo from '@/components/ui/AppLogo';
import IdentityCapture from '@/components/rider/IdentityCapture';
import VerificationPopup from '@/components/rider/VerificationPopup';

interface Job {
  id: string;
  orderNumber: string;
  serviceType: string;
  status: string;
  taskFee: number;
  pickupAddress: string;
  deliveryAddress: string;
  pickupOption?: string | null;
  scheduledDate: string | null;
  scheduledTime?: string | null;
  customer: {
    phone: string;
  };
  itemCount: number;
  createdAt: string;
}

interface AssignedJob extends Job {
  // Offered to this rider and not yet accepted: the order will not move until
  // they answer, and it is passed on if they do not.
  awaitingAcceptance?: boolean;
  responseDueAt?: string | null;
  customer: {
    name: string;
    phone: string;
  };
}

interface RiderSummary {
  fullName: string;
  approvalStatus: string;
  availabilityStatus: string;
  verificationStatus?: string;
  verificationReason?: string | null;
  walletBalance: number;
}

interface EarningsSummary {
  today: number;
  thisWeek: number;
  allTime: number;
}

/** When to collect a job. Nothing to show once the pickup has been done. */
function PickupTime({ job }: { job: Job }) {
  const booking = describeBooking(job);
  if (!booking || !['PAID_UNASSIGNED', 'RIDER_ASSIGNED'].includes(job.status)) return null;
  return (
    <p className="flex items-start gap-2 text-sm font-semibold text-[#1A0A5E]">
      <Calendar size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        {booking.label}: {booking.when}
      </span>
    </p>
  );
}

const STATUS_COLORS: Record<string, string> = {
  RIDER_ASSIGNED: 'bg-blue-100 text-blue-800',
  PICKED_UP: 'bg-yellow-100 text-yellow-800',
  IN_CLEANING: 'bg-purple-100 text-purple-800',
  OUT_FOR_DELIVERY: 'bg-cyan-100 text-cyan-800',
  COMPLETED: 'bg-green-100 text-green-800',
};

export default function RiderDashboardPage() {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [assignedJobs, setAssignedJobs] = useState<AssignedJob[]>([]);
  const [rider, setRider] = useState<RiderSummary | null>(null);
  const [earnings, setEarnings] = useState<EarningsSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [acceptingJobId, setAcceptingJobId] = useState<string | null>(null);
  const [isTogglingAvailability, setIsTogglingAvailability] = useState(false);

  const fetchDashboard = useCallback(async () => {
    try {
      const response = await fetch('/api/riders/jobs');
      if (response.status === 401) {
        router.push('/rider/login');
        return;
      }
      if (!response.ok) throw new Error('Failed to fetch jobs');
      const data = await response.json();
      setJobs(data.jobs || []);
      setAssignedJobs(data.assignedJobs || []);
      setRider(data.rider || null);
      setEarnings(data.earnings || null);
    } catch {
      toast.error('Failed to load jobs');
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const refreshLive = useCallback(async () => {
    await fetchDashboard();
  }, [fetchDashboard]);
  const { lastUpdated, isRefreshing } = useLiveRefresh(refreshLive, { intervalMs: 20_000 });

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/rider/login');
  }

  const handleAcceptJob = async (jobId: string) => {
    setAcceptingJobId(jobId);
    try {
      const response = await fetch(`/api/riders/jobs/${jobId}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: jobId }),
      });

      const result = await response.json();

      if (!response.ok) {
        toast.error(result.error || 'Failed to accept job');
        return;
      }

      toast.success('Job accepted! Find it below under Your Jobs.');
      // Refresh: the job moves from "available" to "assigned to me".
      fetchDashboard();
    } catch {
      toast.error('Error accepting job');
    } finally {
      setAcceptingJobId(null);
    }
  };

  const respondToOffer = async (jobId: string, action: 'ACCEPT' | 'DECLINE') => {
    setAcceptingJobId(jobId);
    try {
      const response = await fetch(`/api/riders/jobs/${jobId}/respond`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok) {
        toast.error(result.error || 'Could not send your answer');
      } else {
        toast.success(
          action === 'ACCEPT'
            ? 'Job accepted.'
            : 'Job declined. It will be offered to another rider.'
        );
      }
      fetchDashboard();
    } catch {
      toast.error('Could not send your answer');
    } finally {
      setAcceptingJobId(null);
    }
  };

  const toggleAvailability = async () => {
    if (!rider) return;
    setIsTogglingAvailability(true);
    try {
      const newStatus = rider.availabilityStatus === 'WORKING' ? 'OFF_DUTY' : 'WORKING';
      const response = await fetch('/api/rider/availability', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ availabilityStatus: newStatus }),
      });
      if (!response.ok) throw new Error('Failed to update status');
      setRider({ ...rider, availabilityStatus: newStatus });
      toast.success(`You are now ${newStatus === 'WORKING' ? 'on duty' : 'off duty'}`);
    } catch {
      toast.error('Failed to update availability');
    } finally {
      setIsTogglingAvailability(false);
    }
  };

  const isWorking = rider?.availabilityStatus === 'WORKING';
  const isApproved = rider?.approvalStatus === 'APPROVED';
  const verificationStatus = rider?.verificationStatus ?? 'UNVERIFIED';
  const isUnderReview = verificationStatus === 'PENDING_REVIEW';
  // Job lists would be empty and misleading for this rider; the gate panel
  // above already explains why, so do not show two "no jobs" empty states.
  const gated = !!rider && (verificationStatus !== 'VERIFIED' || !isApproved);

  return (
    <main className="min-h-screen bg-gray-50">
      <VerificationPopup />
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center gap-4">
          <AppLogo size={32} src="/images/logo.jpeg" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold text-[#1A0A5E]">
              {rider ? `Welcome back, ${rider.fullName.split(' ')[0]}` : 'Rider Dashboard'}
            </h1>
            <LiveBadge lastUpdated={lastUpdated} isRefreshing={isRefreshing} />
          </div>
          <Link
            href="/rider/earnings"
            className="text-sm font-semibold text-[#1A0A5E] hover:underline flex items-center gap-1"
          >
            <DollarSign size={16} /> Earnings
          </Link>
          <Link
            href="/rider/profile"
            className="text-sm font-semibold text-[#1A0A5E] hover:underline flex items-center gap-1"
          >
            <User size={16} /> Profile
          </Link>
          <button
            onClick={handleLogout}
            className="text-sm font-semibold text-red-600 hover:underline flex items-center gap-1"
          >
            <LogOut size={16} /> Sign Out
          </button>
        </div>
      </header>
      <div className="max-w-6xl mx-auto py-8 px-4 space-y-8">
        {/* Availability + earnings summary */}
        <div className="grid gap-4 md:grid-cols-4">
          <div className="bg-white rounded-lg border border-gray-200 p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-gray-500">Availability</p>
              {rider ? (
                <p className={`font-bold mt-1 ${isWorking ? 'text-green-600' : 'text-gray-500'}`}>
                  {isWorking ? 'On Duty' : 'Off Duty'}
                </p>
              ) : (
                <p className="text-gray-400 mt-1">—</p>
              )}
              {!isApproved && rider && (
                <p className="text-xs text-amber-600 mt-1">Pending approval</p>
              )}
            </div>
            {rider && (
              <button
                onClick={toggleAvailability}
                disabled={!isApproved || isTogglingAvailability}
                title={
                  isApproved
                    ? 'Toggle on/off duty'
                    : 'Available once an admin approves your account'
                }
                className={`w-12 h-6 rounded-full relative transition-colors disabled:opacity-50 ${
                  isWorking ? 'bg-green-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${
                    isWorking ? 'left-6' : 'left-0.5'
                  }`}
                />
              </button>
            )}
          </div>
          {[
            { label: 'Earned Today', value: earnings?.today },
            { label: 'This Week', value: earnings?.thisWeek },
            { label: 'Wallet Balance', value: earnings?.allTime },
          ].map((card) => (
            <div key={card.label} className="bg-white rounded-lg border border-gray-200 p-5">
              <p className="text-xs font-semibold uppercase text-gray-500">{card.label}</p>
              <p className="text-2xl font-bold text-[#1A0A5E] mt-1">
                ₦{(card.value ?? 0).toLocaleString()}
              </p>
            </div>
          ))}
        </div>

        {/* Identity gate: the reason there are no jobs is the point, so it
            replaces the job lists rather than sitting above them. */}
        {(verificationStatus !== 'VERIFIED' || !isApproved) && rider && (
          <section className="space-y-4">
            {!isApproved && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <p className="font-bold text-amber-900">
                  {rider.approvalStatus === 'SUSPENDED'
                    ? 'Your account is suspended'
                    : 'Your account is awaiting approval'}
                </p>
                <p className="mt-1 text-sm text-amber-800">
                  {rider.approvalStatus === 'SUSPENDED'
                    ? 'Contact support to have your account reviewed.'
                    : 'You can verify your identity now — it is the part that takes longest. An admin still has to approve your account before jobs appear.'}
                </p>
              </div>
            )}

            {verificationStatus === 'UNVERIFIED' && <IdentityCapture />}

            {verificationStatus === 'FAILED' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-red-200 bg-red-50 p-5">
                  <p className="font-bold text-red-900">Your identity check did not pass</p>
                  <p className="mt-1 text-sm text-red-800">
                    {rider.verificationReason ?? 'The face did not match the NIN record.'}
                  </p>
                </div>
                <IdentityCapture />
              </div>
            )}

            {isUnderReview && <IdentityCapture />}

            {verificationStatus === 'VERIFIED' && (
              <div className="rounded-2xl border border-green-200 bg-green-50 p-5">
                <p className="font-bold text-green-900">Identity verified</p>
                <p className="mt-1 text-sm text-green-800">
                  {isApproved
                    ? 'You are ready to take jobs.'
                    : 'One step left: an admin still needs to approve your account.'}
                </p>
              </div>
            )}
          </section>
        )}

        {gated ? null : (
          <>
            {/* Your in-flight jobs */}
            <section>
              <div className="mb-4">
                <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                  <Briefcase size={20} className="text-[#1A0A5E]" /> Your Jobs
                </h2>
                <p className="text-sm text-gray-600 mt-0.5">
                  {isLoading
                    ? 'Loading...'
                    : `${assignedJobs.length} job${assignedJobs.length !== 1 ? 's' : ''} in progress`}
                </p>
              </div>
              {isLoading ? (
                <div className="flex justify-center items-center py-12">
                  <Loader className="animate-spin text-blue-600" size={32} />
                </div>
              ) : assignedJobs.length === 0 ? (
                <div className="text-center py-8 bg-white rounded-lg border border-gray-200">
                  <AlertCircle className="mx-auto text-gray-400 mb-2" size={32} />
                  <p className="text-gray-600">No active jobs right now</p>
                  <p className="text-gray-500 text-sm">Accept a job below to get started</p>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {assignedJobs.map((job) => (
                    <div
                      key={job.id}
                      className="bg-white rounded-lg border border-gray-200 hover:shadow-lg transition-shadow p-5"
                    >
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <h3 className="font-bold text-gray-900">{job.orderNumber}</h3>
                          <p className="text-sm text-gray-500 mt-0.5">{job.customer.name}</p>
                        </div>
                        <span
                          className={`px-2 py-1 rounded text-xs font-semibold ${
                            STATUS_COLORS[job.status] ?? 'bg-gray-100 text-gray-800'
                          }`}
                        >
                          {job.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-sm space-y-1 text-gray-600 mb-4">
                        <PickupTime job={job} />
                        <p className="flex items-start gap-2">
                          <MapPin size={14} className="text-gray-400 mt-0.5 shrink-0" />
                          <span className="truncate">{job.pickupAddress}</span>
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <p className="flex items-center gap-2">
                            <Clock size={14} className="text-gray-400 shrink-0" />
                            {job.itemCount} item{job.itemCount !== 1 ? 's' : ''}
                          </p>
                          <span className="text-xs font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded border border-green-100">
                            Fee: ₦{job.taskFee.toLocaleString()}
                          </span>
                        </div>
                      </div>
                      {job.awaitingAcceptance ? (
                        <div className="space-y-2">
                          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                            Offered to you. Accept to start
                            {job.responseDueAt
                              ? ` — answer by ${new Date(job.responseDueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                              : ''}
                            .
                          </p>
                          <div className="flex gap-2">
                            <button
                              onClick={() => respondToOffer(job.id, 'ACCEPT')}
                              disabled={acceptingJobId === job.id}
                              className="flex-1 rounded-lg bg-green-600 py-2 font-semibold text-white transition-colors hover:bg-green-700 disabled:opacity-60"
                            >
                              Accept
                            </button>
                            <button
                              onClick={() => respondToOffer(job.id, 'DECLINE')}
                              disabled={acceptingJobId === job.id}
                              className="flex-1 rounded-lg border border-gray-300 bg-white py-2 font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ) : (
                        <Link
                          href={`/rider/job/${job.id}`}
                          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 rounded-lg transition-colors flex items-center justify-center gap-2"
                        >
                          Open Job <ArrowRight size={16} />
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Available jobs */}
            <section>
              <div className="mb-4">
                <h2 className="text-xl font-bold text-gray-900">Available Jobs</h2>
                <p className="text-sm text-gray-600 mt-0.5">
                  {isLoading
                    ? 'Loading jobs...'
                    : `${jobs.length} job${jobs.length !== 1 ? 's' : ''} available`}
                </p>
              </div>
              {isLoading ? (
                <div className="flex justify-center items-center py-12">
                  <Loader className="animate-spin text-blue-600" size={32} />
                </div>
              ) : jobs.length === 0 ? (
                <div className="text-center py-12 bg-white rounded-lg border border-gray-200">
                  <AlertCircle className="mx-auto text-gray-400 mb-3" size={40} />
                  <p className="text-gray-600 text-lg mb-2">No available jobs right now</p>
                  <p className="text-gray-500 text-sm">Check back soon or wait for new orders</p>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {jobs.map((job) => (
                    <div
                      key={job.id}
                      className="bg-white rounded-lg border border-gray-200 hover:shadow-lg transition-shadow p-5"
                    >
                      {/* Header */}
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <h3 className="font-bold text-gray-900">{job.orderNumber}</h3>
                          <p className="text-sm text-gray-500 mt-1">
                            {job.serviceType.replace(/_/g, ' ')}
                          </p>
                        </div>
                        <span className="bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-semibold">
                          Fee: ₦{job.taskFee.toLocaleString()}
                        </span>
                      </div>

                      {/* Customer Info */}
                      <div className="mb-4 space-y-2">
                        <div className="flex items-center gap-2 text-sm">
                          <Phone size={14} className="text-gray-400" />
                          <a
                            href={`tel:${job.customer.phone}`}
                            className="text-blue-600 hover:underline"
                          >
                            {job.customer.phone}
                          </a>
                        </div>
                        <PickupTime job={job} />
                        <div className="flex items-start gap-2 text-sm">
                          <MapPin size={14} className="text-gray-400 mt-0.5" />
                          <div className="text-gray-600">
                            <div className="text-xs text-gray-400 mb-1">Pickup:</div>
                            <p>{job.pickupAddress?.slice(0, 40)}...</p>
                          </div>
                        </div>
                        <div className="flex items-start gap-2 text-sm ml-6">
                          <div className="text-gray-600">
                            <div className="text-xs text-gray-400 mb-1">Delivery:</div>
                            <p>{job.deliveryAddress?.slice(0, 40)}...</p>
                          </div>
                        </div>
                      </div>

                      {/* Details */}
                      <div className="flex items-center gap-4 mb-4 text-xs text-gray-500 bg-gray-50 p-2 rounded">
                        <div>
                          <Clock size={12} className="inline mr-1" />
                          {job.itemCount} item{job.itemCount !== 1 ? 's' : ''}
                        </div>
                        <div>Posted {new Date(job.createdAt).toLocaleDateString()}</div>
                      </div>

                      {/* Action */}
                      <button
                        onClick={() => handleAcceptJob(job.id)}
                        disabled={acceptingJobId === job.id}
                        className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-semibold py-2 rounded-lg transition-colors flex items-center justify-center gap-2"
                      >
                        {acceptingJobId === job.id ? (
                          <>
                            <Loader size={16} className="animate-spin" />
                            Accepting...
                          </>
                        ) : (
                          <>
                            Accept Job
                            <ArrowRight size={16} />
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

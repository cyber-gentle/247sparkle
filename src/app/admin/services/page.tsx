'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, Loader, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { ServiceStatus } from '@/lib/service-status';

const LOOK = {
  ok: { icon: CheckCircle, color: 'text-green-600', label: 'Working' },
  warning: { icon: AlertTriangle, color: 'text-amber-600', label: 'Check this' },
  problem: { icon: XCircle, color: 'text-red-600', label: 'Not working' },
};

export default function AdminServicesPage() {
  const [services, setServices] = useState<ServiceStatus[] | null>(null);

  useEffect(() => {
    let current = true;
    fetch('/api/admin/services')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('failed'))))
      .then((data) => current && setServices(data.services))
      .catch(() => current && toast.error('Failed to check the services'));
    return () => {
      current = false;
    };
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-4xl space-y-6">
        <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC0000]">
            Admin Portal
          </p>
          <h1 className="mt-2 text-3xl font-extrabold text-[#1A0A5E]">Services</h1>
          <p className="mt-1 text-sm text-slate-600">
            The outside services 247Sparkle depends on. Settings are changed in Render.
          </p>
        </header>

        {!services ? (
          <div className="flex justify-center py-16">
            <Loader className="animate-spin text-[#1A0A5E]" size={28} />
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
            {services.map((service) => {
              const { icon: Icon, color, label } = LOOK[service.state];
              return (
                <li key={service.id} className="flex items-start gap-4 p-5">
                  <Icon size={22} className={`mt-0.5 shrink-0 ${color}`} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-bold text-[#1A0A5E]">
                      {service.name}{' '}
                      <span className={`ml-1 text-xs font-bold ${color}`}>{label}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-slate-600">{service.detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}

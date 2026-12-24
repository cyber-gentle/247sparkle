'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ServiceStatus } from '@/lib/service-status';

/** A line on every admin page while a service is missing or in test mode. */
export default function ServiceWarning() {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    let current = true;
    fetch('/api/admin/services?quick=1')
      .then((res) => (res.ok ? res.json() : { services: [] }))
      .then(({ services }: { services: ServiceStatus[] }) => {
        if (current) setNames(services.filter((s) => s.state !== 'ok').map((s) => s.name));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);

  if (names.length === 0) return null;
  return (
    <p className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-center text-sm text-amber-900">
      Needs setting up: {names.join(', ')}.{' '}
      <Link href="/admin/services" className="font-bold underline underline-offset-2">
        See what to fix
      </Link>
    </p>
  );
}

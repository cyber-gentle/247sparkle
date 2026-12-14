import React from 'react';
import type { JsonLd } from '@/lib/structured-data';

/**
 * Renders schema.org JSON-LD as a script tag. Server component: the data
 * ships in the HTML so crawlers see it without executing JavaScript.
 */
export default function JsonLdScript({ data }: { data: JsonLd }) {
  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

'use client';

import { useEffect } from 'react';
import { reportPageError } from '@/lib/report-event';

/** The last resort, when the layout itself crashed: no app styles are loaded. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    reportPageError();
  }, []);

  return (
    <html lang="en-NG">
      <body style={{ fontFamily: 'sans-serif', padding: '4rem 1.5rem', textAlign: 'center' }}>
        <h1>Something went wrong</h1>
        <p>247Sparkle could not load. Please try again.</p>
        <button type="button" onClick={reset}>
          Try again
        </button>
      </body>
    </html>
  );
}

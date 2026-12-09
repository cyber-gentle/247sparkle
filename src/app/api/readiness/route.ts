import { NextResponse } from 'next/server';
import { checkReadiness } from '@/lib/health';
import { brevoEnvNames, emailHealth, getEmailFromAddress, parseFromAddress } from '@/lib/email';
import { logger } from '@/lib/logger';

const noStoreHeaders = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET() {
  const readiness = await checkReadiness();

  if (!readiness.ready) {
    logger.error('readiness_check_failed', { checks: readiness.checks });
  }

  return NextResponse.json(
    {
      status: readiness.ready ? 'ready' : 'not_ready',
      service: '247Sparkle',
      checks: {
        ...readiness.checks,
        // Which provider will actually send, and the address it will send as.
        // No key material: the sender address is already public in every email.
        emailProvider: emailHealth().provider,
        emailFrom: parseFromAddress(getEmailFromAddress()).email,
        // Did the keys reach the process at all? A missing Brevo key silently
        // falls back to Resend and looks identical from outside.
        emailKeys: emailHealth().config,
        // Names only, quoted so stray whitespace shows. A misnamed variable
        // looks exactly like a missing one from the outside.
        brevoEnv: brevoEnvNames(),
      },
      timestamp: new Date().toISOString(),
    },
    { status: readiness.ready ? 200 : 503, headers: noStoreHeaders }
  );
}

import { dojahBalance, dojahEnvironment } from '@/lib/dojah';
import { emailHealth, getEmailFromAddress, parseFromAddress } from '@/lib/email';
import { getBalanceKobo, paystackMode } from '@/lib/paystack';

/**
 * Whether the outside services the site depends on are set up, for admins.
 * Reports modes, balances and what to do. Never any part of a key.
 */
export type ServiceStatus = {
  id: string;
  name: string;
  state: 'ok' | 'warning' | 'problem';
  detail: string;
};

const naira = (amount: number) =>
  `₦${amount.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/** Dojah charges per check, so warn while there is still time to top up. */
const LOW_DOJAH_NAIRA = 2_000;

async function identity(ask: boolean): Promise<ServiceStatus> {
  const service = { id: 'dojah', name: 'Identity checks (Dojah)' };
  const mode = dojahEnvironment();
  if (mode === 'none') {
    return {
      ...service,
      state: 'problem',
      detail: 'Not connected, so riders and shops cannot sign up. Set the Dojah app ID and key.',
    };
  }
  if (mode === 'sandbox') {
    return {
      ...service,
      state: 'warning',
      detail: 'In test mode: results are not real identity checks. Set DOJAH_ENV to live.',
    };
  }
  if (!ask) return { ...service, state: 'ok', detail: 'Live.' };

  const balance = await dojahBalance();
  if (balance === null) {
    return { ...service, state: 'problem', detail: 'Live, but Dojah did not accept the request.' };
  }
  return balance < LOW_DOJAH_NAIRA
    ? { ...service, state: 'warning', detail: `Live. Credit is low: ${naira(balance)}.` }
    : { ...service, state: 'ok', detail: `Live. Credit: ${naira(balance)}.` };
}

async function payments(ask: boolean): Promise<ServiceStatus> {
  const service = { id: 'paystack', name: 'Payments and shop payouts (Paystack)' };
  const mode = paystackMode();
  if (mode === 'none') {
    return {
      ...service,
      state: 'problem',
      detail: 'Not connected, so customers cannot pay. Set the Paystack secret key.',
    };
  }
  if (mode === 'test') {
    return {
      ...service,
      state: 'warning',
      detail: 'In test mode: no real money moves. Set the live Paystack secret key.',
    };
  }
  if (!ask) return { ...service, state: 'ok', detail: 'Live.' };

  const balance = await getBalanceKobo().catch(() => null);
  return balance === null
    ? { ...service, state: 'problem', detail: 'Live, but Paystack did not accept the request.' }
    : {
        ...service,
        state: 'ok',
        detail: `Live. Balance for payouts: ${naira(balance / 100)}. Transfers must be enabled, and “Confirm transfers before sending” turned off, in Paystack.`,
      };
}

function email(): ServiceStatus {
  const service = { id: 'email', name: 'Email' };
  const { status, provider } = emailHealth();
  if (status === 'unconfigured') {
    return {
      ...service,
      state: 'problem',
      detail: 'Not connected: no password resets, order updates or job offers are sent.',
    };
  }
  const from = parseFromAddress(getEmailFromAddress()).email;
  return status === 'sandbox'
    ? { ...service, state: 'warning', detail: 'In test mode: only the account owner gets emails.' }
    : { ...service, state: 'ok', detail: `Sending with ${provider} from ${from}.` };
}

function alerts(): ServiceStatus {
  return {
    id: 'alerts',
    name: 'Emails about new enquiries',
    ...(process.env.LEAD_ALERT_EMAIL?.trim()
      ? { state: 'ok', detail: 'New messages and quote requests are emailed to you.' }
      : {
          state: 'warning',
          detail:
            'Nobody is emailed about new messages and quote requests; they only show under Quotations. Set LEAD_ALERT_EMAIL.',
        }),
  };
}

function scheduledJobs(): ServiceStatus {
  return {
    id: 'cron',
    name: 'Scheduled jobs',
    ...(process.env.CRON_SECRET?.trim()
      ? { state: 'ok', detail: 'Ready. GitHub runs them; the same CRON_SECRET must be set there.' }
      : {
          state: 'problem',
          detail: 'Payouts and job reassignment cannot run. Set CRON_SECRET here and in GitHub.',
        }),
  };
}

/** `ask` also calls Dojah and Paystack to test the keys and read the balances. */
export async function serviceStatuses({ ask }: { ask: boolean }): Promise<ServiceStatus[]> {
  const [dojah, paystack] = await Promise.all([identity(ask), payments(ask)]);
  return [dojah, paystack, email(), alerts(), scheduledJobs()];
}

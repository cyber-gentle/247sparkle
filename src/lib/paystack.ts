import axios from 'axios';
import { paystackError } from '@/lib/paystack-errors';

const PAYSTACK_BASE_URL = 'https://api.paystack.co';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;

/**
 * Give up on a stuck call. This never causes a second charge or transfer: both
 * are sent under a reference that is looked up before anything is sent again.
 */
const TIMEOUT_MS = 30_000;

const paystackAPI = axios.create({
  baseURL: PAYSTACK_BASE_URL,
  timeout: TIMEOUT_MS,
  headers: {
    Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
    'Content-Type': 'application/json',
  },
});

export interface InitializePaymentResponse {
  status: boolean;
  message: string;
  data: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

export interface VerifyPaymentResponse {
  status: boolean;
  message: string;
  data: {
    id: number;
    reference: string;
    amount: number;
    currency?: string;
    paid_at: string;
    status:
      | 'success'
      | 'failed'
      | 'abandoned'
      | 'reversed'
      | 'pending'
      | 'ongoing'
      | 'processing'
      | 'queued';
    customer: {
      id: number;
      email: string;
      phone: string;
    };
  };
}

export interface BankInfo {
  id: number;
  name: string;
  code: string;
  longcode: string;
  gateway: string;
  pay_with_transfer: boolean;
  active: boolean;
  is_deleted: boolean;
  country_id: number;
}

export interface ResolvedAccount {
  account_number: string;
  account_name: string;
  bank_id: number;
}

/**
 * Initialize a payment with Paystack
 *
 * `callbackUrl` is where Paystack sends the customer's browser after checkout
 * (with `?reference=...&trxref=...` appended). The confirmation flow there
 * calls the verify endpoint, which is the client-side closure of the payment
 * loop for local deployments where the webhook can't reach the app.
 */
export async function initializePayment(
  email: string,
  amountKobo: number,
  metadata?: Record<string, any>,
  callbackUrl?: string,
  reference?: string
): Promise<InitializePaymentResponse> {
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
    throw new Error('Payment amount must be a positive integer kobo value');
  }

  try {
    const response = await paystackAPI.post<InitializePaymentResponse>('/transaction/initialize', {
      email,
      amount: amountKobo,
      metadata: metadata || {},
      ...(callbackUrl ? { callback_url: callbackUrl } : {}),
      ...(reference ? { reference } : {}),
    });
    return response.data;
  } catch (error: any) {
    throw new Error(
      `Failed to initialize payment: ${error.response?.data?.message || error.message}`
    );
  }
}

/**
 * Verify a payment with Paystack
 */
export async function verifyPayment(reference: string): Promise<VerifyPaymentResponse> {
  try {
    const response = await paystackAPI.get<VerifyPaymentResponse>(
      `/transaction/verify/${reference}`
    );
    return response.data;
  } catch (error: any) {
    throw paystackError('Failed to verify payment', error);
  }
}

/** Which Paystack account the key belongs to: real money, or test. */
export function paystackMode(): 'live' | 'test' | 'none' {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!key) return 'none';
  return key.startsWith('sk_live_') ? 'live' : 'test';
}

/** What is available to pay shops with. */
export async function getBalanceKobo(): Promise<number> {
  try {
    const response = await paystackAPI.get<{ data: { currency: string; balance: number }[] }>(
      '/balance'
    );
    return response.data.data.find((entry) => entry.currency === 'NGN')?.balance ?? 0;
  } catch (error: any) {
    throw new Error(`Failed to read balance: ${error.response?.data?.message || error.message}`);
  }
}

/**
 * Get list of Nigerian banks
 */
export async function getNigerianBanks(): Promise<BankInfo[]> {
  try {
    const response = await paystackAPI.get<{
      status: boolean;
      message: string;
      data: BankInfo[];
    }>('/bank?country=nigeria');
    return response.data.data;
  } catch (error: any) {
    throw new Error(`Failed to fetch banks: ${error.response?.data?.message || error.message}`);
  }
}

/**
 * Resolve account name from account number and bank code
 */
export async function resolveAccountName(
  accountNumber: string,
  bankCode: string
): Promise<ResolvedAccount> {
  try {
    const response = await paystackAPI.get<{
      status: boolean;
      message: string;
      data: ResolvedAccount;
    }>('/bank/resolve', {
      params: {
        account_number: accountNumber,
        bank_code: bankCode,
      },
    });
    return response.data.data;
  } catch (error: any) {
    throw new Error(`Failed to resolve account: ${error.response?.data?.message || error.message}`);
  }
}

/**
 * Check if a payment was successful
 */
export async function isPaymentSuccessful(reference: string): Promise<boolean> {
  try {
    const result = await verifyPayment(reference);
    return result.data.status === 'success';
  } catch {
    return false;
  }
}

// ============= TRANSFERS (partner payouts) =============
//
// A partner payout is money going out, not a customer charge. Paystack requires
// the business to have Transfers enabled and a funded balance; creation also
// needs the recipient to be created and validated first.

export interface TransferRecipient {
  recipient_code: string;
  name: string;
  account_number: string;
  bank_code: string;
}

export interface CreateTransferRecipientResponse {
  status: boolean;
  message: string;
  data: TransferRecipient;
}

export interface TransferRecord {
  reference: string;
  transfer_code: string;
  status:
    | 'pending'
    | 'success'
    | 'failed'
    | 'reversed'
    | 'otp'
    | 'blocked'
    | 'rejected'
    | 'abandoned'
    | 'received';
  amount: number;
  reason?: string;
  recipient: string;
}

export interface InitiateTransferResponse {
  status: boolean;
  message: string;
  data: TransferRecord;
}

export interface VerifyTransferResponse {
  status: boolean;
  message: string;
  data: TransferRecord;
}

/**
 * Create (or reuse) a Paystack transfer recipient for a bank account.
 * account_name is required by newer Paystack accounts.
 */
export async function createTransferRecipient(params: {
  accountNumber: string;
  bankCode: string;
  accountName: string;
}): Promise<CreateTransferRecipientResponse> {
  try {
    const response = await paystackAPI.post<CreateTransferRecipientResponse>('/transferrecipient', {
      type: 'nuban',
      name: params.accountName,
      account_number: params.accountNumber,
      bank_code: params.bankCode,
      currency: 'NGN',
    });
    return response.data;
  } catch (error: any) {
    throw new Error(
      `Failed to create transfer recipient: ${error.response?.data?.message || error.message}`
    );
  }
}

/**
 * Initiate a single Paystack transfer. `reference` is our idempotency key — the
 * same reference always maps to at most one transfer at Paystack.
 */
export async function initiateTransfer(params: {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason: string;
}): Promise<InitiateTransferResponse> {
  if (!Number.isSafeInteger(params.amountKobo) || params.amountKobo <= 0) {
    throw new Error('Transfer amount must be a positive integer kobo value');
  }
  try {
    const response = await paystackAPI.post<InitiateTransferResponse>('/transfer', {
      source: 'balance',
      amount: params.amountKobo,
      recipient: params.recipientCode,
      reference: params.reference,
      reason: params.reason,
    });
    return response.data;
  } catch (error: any) {
    throw new Error(
      `Failed to initiate transfer: ${error.response?.data?.message || error.message}`
    );
  }
}

/**
 * Fetch the authoritative status of a transfer by reference or transfer code.
 */
export async function verifyTransfer(referenceOrCode: string): Promise<VerifyTransferResponse> {
  try {
    const response = await paystackAPI.get<VerifyTransferResponse>(
      `/transfer/verify/${referenceOrCode}`
    );
    return response.data;
  } catch (error: any) {
    throw paystackError('Failed to verify transfer', error);
  }
}

/**
 * Paystack uses "success" for completed transfers; anything else means the
 * money has not (yet) reached the partner's bank account.
 */
export function isTransferSuccessful(transfer: TransferRecord): boolean {
  return transfer.status === 'success';
}

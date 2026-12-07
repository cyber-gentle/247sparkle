import { randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

const BUCKET = 'partner-identity';
const PREFIX = 'private-identity:';

function storageConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const secret = process.env.JWT_SECRET;
  if (!url || !key || !secret) throw new Error('Private identity storage is not configured');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co')) {
    throw new Error('Invalid Supabase URL');
  }
  return { url, key, signingKey: new TextEncoder().encode(secret) };
}

function objectUrl(url: string, path: string) {
  return `${url}/storage/v1/object/${BUCKET}/${encodeURIComponent(path)}`;
}

export async function uploadPrivateIdentity(buffer: Buffer, mime: string): Promise<string> {
  const { url, key, signingKey } = storageConfig();
  const path = randomUUID();
  const response = await fetch(objectUrl(url, path), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      apikey: key,
      'Content-Type': mime,
      'x-upsert': 'false',
    },
    body: new Uint8Array(buffer),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Private identity upload failed');
  return new SignJWT({ path, purpose: 'partner-identity-upload' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(signingKey);
}

export async function identityPathFromReceipt(receipt: string): Promise<string | null> {
  try {
    const { signingKey } = storageConfig();
    const { payload } = await jwtVerify(receipt, signingKey, { algorithms: ['HS256'] });
    if (payload.purpose !== 'partner-identity-upload' || typeof payload.path !== 'string')
      return null;
    if (!/^[0-9a-f-]{36}$/i.test(payload.path)) return null;
    return `${PREFIX}${payload.path}`;
  } catch {
    return null;
  }
}

export async function readPrivateIdentity(storedPath: string): Promise<Response | null> {
  if (!storedPath.startsWith(PREFIX)) return null;
  const path = storedPath.slice(PREFIX.length);
  if (!/^[0-9a-f-]{36}$/i.test(path)) return null;
  const { url, key } = storageConfig();
  return fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${encodeURIComponent(path)}`, {
    headers: { Authorization: `Bearer ${key}`, apikey: key },
    cache: 'no-store',
  });
}

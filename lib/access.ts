/**
 * Demo access gate: anyone with an email address on the allowed domain gets in; everyone else is
 * declined. Every attempt is logged. Settings come from environment variables:
 *
 *   ACCESS_ALLOWED_DOMAINS  comma-separated email domains allowed in (default "sitecore.com")
 *   ACCESS_SECRET           secret used to sign the session cookie (set this in production)
 *   ACCESS_LOG_WEBHOOK_URL  optional URL that receives each attempt as JSON (Slack, Zapier, Make…)
 *   ACCESS_DISABLED         "true" turns the gate off (local development)
 */

export const ACCESS_COOKIE = 'sai_demo_access';
export const ACCESS_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function accessGateEnabled(): boolean {
  return process.env.ACCESS_DISABLED?.trim().toLowerCase() !== 'true';
}

export function allowedDomains(): string[] {
  return (process.env.ACCESS_ALLOWED_DOMAINS || 'sitecore.com')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

const EMAIL_RE = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/;

export function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase().slice(0, 254) : '';
}

/** True when the email is well formed and its domain is exactly an allowed domain. */
export function isAllowedEmail(email: string): boolean {
  const m = email.match(EMAIL_RE);
  return Boolean(m && allowedDomains().includes(m[1]));
}

// A random secret is used when ACCESS_SECRET is unset: sessions then last only as long as the
// server instance, so people may be asked to sign in again. Set ACCESS_SECRET to avoid that.
let fallbackSecret: string | null = null;
function secret(): string {
  const configured = process.env.ACCESS_SECRET?.trim();
  if (configured) return configured;
  if (!fallbackSecret) {
    fallbackSecret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    console.warn('[access] ACCESS_SECRET is not set; using a temporary secret for this server instance.');
  }
  return fallbackSecret;
}

function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64Url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}

/** Signed session value: base64url(email).expiry.signature */
export async function createSessionToken(email: string): Promise<string> {
  const payload = `${toBase64Url(new TextEncoder().encode(email))}.${Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS}`;
  return `${payload}.${await hmac(payload)}`;
}

/** The signed-in email, or null when the token is missing, tampered with, expired or off-domain. */
export async function verifySessionToken(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [emailB64, exp, sig] = parts;
  const expected = await hmac(`${emailB64}.${exp}`);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0 || Number(exp) * 1000 < Date.now()) return null;
  try {
    const b64 = emailB64.replace(/-/g, '+').replace(/_/g, '/');
    const email = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    return isAllowedEmail(email) ? email : null;
  } catch {
    return null;
  }
}

export interface AccessLogEntry {
  event: 'access_granted' | 'access_denied' | 'signed_out';
  email: string;
  at: string;
  ip: string | null;
  userAgent: string | null;
  country: string | null;
}

/**
 * Records an attempt: one JSON line in the server log (Vercel → Logs, search "[access]"), and a
 * POST to ACCESS_LOG_WEBHOOK_URL when it is set.
 */
export async function logAccess(entry: AccessLogEntry): Promise<void> {
  console.log(`[access] ${JSON.stringify(entry)}`);
  const webhook = process.env.ACCESS_LOG_WEBHOOK_URL?.trim();
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...entry, text: `Demo ${entry.event.replace('_', ' ')}: ${entry.email || '(empty)'}` }),
      signal: AbortSignal.timeout(4000),
    });
  } catch (err) {
    console.warn('[access] webhook failed:', err instanceof Error ? err.message : err);
  }
}

/** Only same-site paths are allowed as the post-sign-in destination. */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  return raw.slice(0, 500);
}

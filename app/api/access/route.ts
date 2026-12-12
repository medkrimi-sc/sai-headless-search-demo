import { NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_COOKIE,
  ACCESS_TTL_SECONDS,
  allowedDomains,
  createSessionToken,
  isAllowedEmail,
  logAccess,
  normalizeEmail,
  safeNextPath,
} from '@/lib/access';

function requestInfo(req: NextRequest) {
  return {
    ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || null,
    userAgent: req.headers.get('user-agent')?.slice(0, 300) || null,
    country: req.headers.get('x-vercel-ip-country') || null,
  };
}

/** POST { email, next } → sets the session cookie when the email's domain is allowed. */
export async function POST(req: NextRequest) {
  let body: { email?: unknown; next?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // treated as an empty email
  }
  const email = normalizeEmail(body.email);
  const at = new Date().toISOString();

  if (!isAllowedEmail(email)) {
    await logAccess({ event: 'access_denied', email, at, ...requestInfo(req) });
    const domains = allowedDomains().map((d) => `@${d}`).join(' or ');
    return NextResponse.json({ ok: false, error: `Access is limited to ${domains} email addresses.` }, { status: 403 });
  }

  await logAccess({ event: 'access_granted', email, at, ...requestInfo(req) });
  const res = NextResponse.json({ ok: true, next: safeNextPath(typeof body.next === 'string' ? body.next : '/') });
  res.cookies.set(ACCESS_COOKIE, await createSessionToken(email), {
    httpOnly: true,
    secure: req.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: ACCESS_TTL_SECONDS,
  });
  return res;
}

import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_COOKIE, logAccess, verifySessionToken } from '@/lib/access';

/** GET /api/access/logout → clears the session and returns to the sign-in page. */
export async function GET(req: NextRequest) {
  const email = await verifySessionToken(req.cookies.get(ACCESS_COOKIE)?.value);
  if (email) {
    await logAccess({
      event: 'signed_out',
      email,
      at: new Date().toISOString(),
      ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
      userAgent: req.headers.get('user-agent')?.slice(0, 300) || null,
      country: req.headers.get('x-vercel-ip-country') || null,
    });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/access/';
  url.search = '';
  const res = NextResponse.redirect(url);
  res.cookies.set(ACCESS_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}

import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, accessGateEnabled, verifySessionToken } from '@/lib/access';

/**
 * Paths that stay public: the sign-in page and its API, and the feed and sitemap endpoints, which
 * the SitecoreAI Search crawler reads without signing in.
 */
const PUBLIC_PREFIXES = ['/access', '/api/access', '/api/feed', '/api/sitemap'];

export async function proxy(req: NextRequest) {
  if (!accessGateEnabled()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();

  const email = await verifySessionToken(req.cookies.get(ACCESS_COOKIE)?.value);
  if (email) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/access/';
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except Next.js assets and static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico)$).*)'],
};

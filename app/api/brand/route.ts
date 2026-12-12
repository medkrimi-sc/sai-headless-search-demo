import { NextRequest, NextResponse } from 'next/server';
import { grabBrand } from '@/lib/brand';
import { parseProspectSite } from '@/lib/prospect-feed';

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const rawUrl = req.nextUrl.searchParams.get('url')?.trim() || '';
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  // Same validation as the feed: public http(s) sites only (no localhost, private or link-local IPs)
  let parsed: URL;
  try {
    const site = parseProspectSite(rawUrl);
    parsed = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    if (parsed.origin !== site.origin) throw new Error('Invalid website URL');
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid website URL' }, { status: 400 });
  }

  const result = await grabBrand(parsed.toString());
  return NextResponse.json(result);
}

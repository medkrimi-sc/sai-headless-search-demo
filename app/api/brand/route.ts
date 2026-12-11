import { NextRequest, NextResponse } from 'next/server';
import { grabBrand } from '@/lib/brand';

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const rawUrl = req.nextUrl.searchParams.get('url')?.trim() || '';
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid website URL' }, { status: 400 });
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return NextResponse.json({ error: 'Only http/https URLs are supported' }, { status: 400 });
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.endsWith('.local')
  ) {
    return NextResponse.json({ error: 'Private or local addresses are not supported' }, { status: 400 });
  }

  const result = await grabBrand(parsed.toString());
  return NextResponse.json(result);
}

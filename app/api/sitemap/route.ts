import { NextRequest, NextResponse } from 'next/server';
import {
  discoverProspectUrls,
  parseProspectQuery,
  renderSitemapXml,
  type ProspectQuery,
} from '@/lib/prospect-feed';

export const maxDuration = 60;

const MAX_SITEMAP_URLS = 1000;
const TIME_BUDGET_MS = 40_000;

/**
 * GET /api/sitemap/?url=https://prospect.com&type=products&path=/shop&limit=200
 * Returns an XML sitemap (sitemaps.org 0.9) of discovered content URLs.
 */
export async function GET(req: NextRequest) {
  const startedAt = Date.now();

  let query: ProspectQuery;
  try {
    query = parseProspectQuery(req.nextUrl.searchParams, MAX_SITEMAP_URLS);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid request' },
      { status: 400 }
    );
  }

  try {
    const { urls, source } = await discoverProspectUrls(query, startedAt + TIME_BUDGET_MS);
    const xml = renderSitemapXml(urls.slice(0, query.limit));

    return new NextResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'X-Discovery-Source': source,
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Sitemap generation failed' },
      { status: 502 }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { buildProspectFeed, parseProspectQuery, type ProspectQuery } from '@/lib/prospect-feed';

export const maxDuration = 60;

const MAX_FEED_ITEMS = 1000;
const TIME_BUDGET_MS = 40_000;

/**
 * GET /api/feed/?url=https://prospect.com&type=events&path=/us/en&limit=50
 * Returns a JSON feed of discovered content with enriched metadata.
 */
export async function GET(req: NextRequest) {
  const startedAt = Date.now();

  let query: ProspectQuery;
  try {
    query = parseProspectQuery(req.nextUrl.searchParams, MAX_FEED_ITEMS);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid request' },
      { status: 400 }
    );
  }

  try {
    const { items, discovery, discoveredCount } = await buildProspectFeed(query, startedAt + TIME_BUDGET_MS);

    return NextResponse.json(
      {
        generatedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        source: {
          website: query.site.origin,
          contentType: query.type,
          pathFilter: query.pathFilter || null,
          discovery,
          discoveredCount,
          limit: query.limit,
        },
        count: items.length,
        items,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Feed generation failed' },
      { status: 502 }
    );
  }
}

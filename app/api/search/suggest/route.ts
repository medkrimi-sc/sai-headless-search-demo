import { NextRequest, NextResponse } from 'next/server';
import {
  getSearchService,
  getSitecoreSearchConfig,
  normalizeSearchDocument,
  type SitecoreSearchOverrides,
} from '@/lib/sitecore-search';

function extractOverrides(req: NextRequest): SitecoreSearchOverrides {
  return {
    contextId: req.headers.get('x-sitecore-context-id') || undefined,
    searchIndexId: req.headers.get('x-sitecore-index-id') || undefined,
    locale: req.headers.get('x-sitecore-locale') || undefined,
    websiteUrl: req.headers.get('x-source-website-url') || undefined,
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const keyphrase = (searchParams.get('q') || searchParams.get('keyphrase') || '').trim();
  const overrides = extractOverrides(req);

  if (!keyphrase) {
    return NextResponse.json({
      configured: getSitecoreSearchConfig(overrides).configured,
      querySuggestions: [],
      previewResults: [],
    });
  }

  const ctx = getSearchService(overrides);
  if (!ctx) {
    const cfg = getSitecoreSearchConfig(overrides);
    return NextResponse.json({
      configured: false,
      missingVars: cfg.missingVars,
      querySuggestions: [],
      previewResults: [],
    });
  }

  const { service, config } = ctx;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  const startedAt = Date.now();

  try {
    const response = await service.suggest(
      {
        searchIndexId: config.searchIndexId,
        keyphrase,
        ...(config.locale ? { locale: config.locale } : {}),
      },
      { signal: controller.signal }
    );

    clearTimeout(timeoutId);

    const previewResults = (response.previewResults || []).map((d) => normalizeSearchDocument(d, overrides.websiteUrl));

    return NextResponse.json({
      configured: true,
      latencyMs: Date.now() - startedAt,
      querySuggestions: response.querySuggestions || [],
      previewResults,
    });
  } catch (error) {
    clearTimeout(timeoutId);
    const message = error instanceof Error ? error.message : 'Suggest request failed';
    return NextResponse.json(
      {
        configured: true,
        latencyMs: Date.now() - startedAt,
        error: message,
        querySuggestions: [],
        previewResults: [],
      },
      { status: 502 }
    );
  }
}

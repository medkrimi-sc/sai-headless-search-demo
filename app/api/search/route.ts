import { NextRequest, NextResponse } from 'next/server';
import type { FacetField, FacetRequest, SortSetting } from '@sitecore-content-sdk/search';
import {
  getSearchService,
  getSitecoreSearchConfig,
  normalizeSearchDocument,
  type SitecoreSearchOverrides,
} from '@/lib/sitecore-search';
import { explainRanking, pinnedIds } from '@/lib/merchandising';

interface SearchPayload {
  keyphrase?: string;
  limit?: number;
  offset?: number;
  sort?: SortSetting | SortSetting[];
  facets?: Record<string, string[]>;
  contextId?: string;
  searchIndexId?: string;
  locale?: string;
}

function extractHeaderOverrides(req: NextRequest): SitecoreSearchOverrides {
  return {
    contextId: req.headers.get('x-sitecore-context-id') || undefined,
    searchIndexId: req.headers.get('x-sitecore-index-id') || undefined,
    locale: req.headers.get('x-sitecore-locale') || undefined,
    websiteUrl: req.headers.get('x-source-website-url') || undefined,
  };
}

async function executeSearch(payload: SearchPayload, headerOverrides: SitecoreSearchOverrides) {
  const overrides: SitecoreSearchOverrides = {
    contextId: payload.contextId || headerOverrides.contextId,
    searchIndexId: payload.searchIndexId || headerOverrides.searchIndexId,
    locale: payload.locale || headerOverrides.locale,
    websiteUrl: headerOverrides.websiteUrl,
  };

  const ctx = getSearchService(overrides);
  if (!ctx) {
    const cfg = getSitecoreSearchConfig(overrides);
    return NextResponse.json({
      configured: false,
      missingVars: cfg.missingVars,
      total: 0,
      results: [],
      facets: [],
    });
  }

  const { service, config } = ctx;
  const keyphrase = payload.keyphrase?.trim() || undefined;
  const limit = Math.max(1, Math.min(500, Number(payload.limit) || 24));
  const offset = Math.max(0, Number(payload.offset) || 0);

  const facetFields: FacetField[] = [];
  if (payload.facets && typeof payload.facets === 'object') {
    for (const [name, values] of Object.entries(payload.facets)) {
      const cleaned = Array.isArray(values)
        ? values.map((v) => String(v).trim()).filter(Boolean)
        : [];
      if (cleaned.length > 0) {
        facetFields.push({
          name,
          filters: [
            {
              operator: 'eq',
              value: cleaned.length === 1 ? cleaned[0] : cleaned,
            },
          ],
        });
      }
    }
  }

  const facet: FacetRequest = {
    all: true,
    ...(facetFields.length > 0 ? { fields: facetFields } : {}),
  };

  const requestParams = {
    searchIndexId: config.searchIndexId,
    ...(keyphrase ? { keyphrase } : {}),
    ...(payload.sort ? { sort: payload.sort } : {}),
    limit,
    offset,
    ...(config.locale ? { locale: config.locale } : {}),
    facet,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  const startedAt = Date.now();

  try {
    let response;
    let sortFallback = false;
    let sortError: string | undefined;

    try {
      response = await service.search(requestParams, { signal: controller.signal });
    } catch (err) {
      if (payload.sort) {
        // The active SitecoreAI index may not have this field marked as sortable.
        // Retry without server-side sort and apply in-memory sort as a fallback.
        sortFallback = true;
        sortError = err instanceof Error ? err.message : String(err);
        const { sort: _omit, ...fallbackParams } = requestParams;
        response = await service.search(fallbackParams, { signal: controller.signal });
      } else {
        throw err;
      }
    }

    clearTimeout(timeoutId);

    let results = (response.results || []).map((d) => normalizeSearchDocument(d, overrides.websiteUrl));
    let total = response.total ?? results.length;
    let facets = response.facets || [];
    let didYouMean: string[] = [];
    let autoCorrectedQuery: string | null = null;

    // Check whether the returned results actually contain the searched keyphrase
    // (if only 1-3 pinned items came back from a SitecoreAI rule, none of them will match the partial word).
    const keyphraseLower = keyphrase ? keyphrase.toLowerCase() : '';
    const hasRealMatch =
      !keyphraseLower ||
      results.some((r) => {
        const hay = `${r.name} ${r.description} ${r.brand} ${r.category} ${r.partNumber} ${r.modelNumber} ${r.sku}`.toLowerCase();
        return hay.includes(keyphraseLower);
      });

    // Half-word / prefix, typo & "Did you mean" fallback via service.suggest() when search returns 0 real matches
    if (keyphrase && (results.length === 0 || (results.length <= 5 && !hasRealMatch))) {
      try {
        const probeQueries: string[] = [keyphrase];
        // Progressive prefix trimming for typos like "edasst" -> "edass" -> "edas"
        for (let trim = 1; trim <= 3; trim++) {
          if (keyphrase.length - trim >= 3) {
            probeQueries.push(keyphrase.slice(0, keyphrase.length - trim));
          }
        }

        let candidates: string[] = [];
        for (const probe of probeQueries) {
          const suggestRes = await service.suggest(
            {
              searchIndexId: config.searchIndexId,
              keyphrase: probe,
              ...(config.locale ? { locale: config.locale } : {}),
            },
            { signal: controller.signal }
          );
          const rawSuggestions = Array.isArray(suggestRes?.querySuggestions)
            ? suggestRes.querySuggestions
            : [];
          candidates = Array.from(
            new Set(
              rawSuggestions
                .map((item) =>
                  typeof item?.queryPlusText === 'string' && item.queryPlusText.trim()
                    ? item.queryPlusText.trim()
                    : typeof item?.text === 'string' && item.text.trim()
                      ? item.text.trim()
                      : ''
                )
                .filter((s: string) => s && s.toLowerCase() !== keyphrase.toLowerCase())
            )
          );
          if (candidates.length > 0) break;
        }
        didYouMean = candidates.slice(0, 5);

        if (didYouMean.length > 0) {
          const topSuggestion = didYouMean[0];
          const retryParams = { ...requestParams, keyphrase: topSuggestion };
          try {
            const retryRes = await service.search(retryParams, { signal: controller.signal });
            const retryDocs = (retryRes.results || []).map((d) => normalizeSearchDocument(d, overrides.websiteUrl));
            if (retryDocs.length > 0) {
              results = retryDocs;
              total = retryRes.total ?? retryDocs.length;
              facets = retryRes.facets || facets;
              autoCorrectedQuery = topSuggestion;
            }
          } catch {
            // Keep 0 results + didYouMean suggestions if retry fails
          }
        }
      } catch {
        // Ignore suggest errors on fallback
      }
    }

    if (sortFallback && payload.sort) {
      const sortSpec = Array.isArray(payload.sort) ? payload.sort[0] : payload.sort;
      if (sortSpec) {
        const dir = sortSpec.order === 'desc' ? -1 : 1;
        results.sort((a, b) => {
          if (sortSpec.name === 'listPriceUsd' || sortSpec.name === 'price') {
            const pa = a.price ?? (dir === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
            const pb = b.price ?? (dir === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
            return (pa - pb) * dir;
          }
          if (sortSpec.name === 'brand') {
            return (a.brand || '').localeCompare(b.brand || '', undefined, { sensitivity: 'base' }) * dir;
          }
          return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }) * dir;
        });
      }
    }

    // Mark results placed by pin and boost rules (the API doesn't say which), for the demo UI
    const pinned = await pinnedIds(
      service,
      config.searchIndexId,
      `${config.contextId}|${config.searchIndexId}|${config.locale || ''}`,
      config.locale
    );
    const explained = explainRanking(results, {
      pinned,
      keyphrase: autoCorrectedQuery || keyphrase || '',
      offset,
      relevanceOrder: !payload.sort,
    });

    return NextResponse.json({
      configured: true,
      latencyMs: Date.now() - startedAt,
      total,
      limit,
      offset,
      results: explained,
      facets,
      didYouMean,
      autoCorrectedQuery,
      debug: {
        searchIndexId: config.searchIndexId,
        locale: config.locale || null,
        requestParams,
        ...(sortFallback ? { sortFallback: true, sortError } : {}),
        ...(autoCorrectedQuery ? { autoCorrectedQuery, didYouMean } : {}),
      },
    });
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof RangeError || error instanceof TypeError) {
      return NextResponse.json(
        { configured: true, latencyMs: Date.now() - startedAt, error: error.message, total: 0, results: [], facets: [] },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : 'Search request failed';
    return NextResponse.json(
      { configured: true, latencyMs: Date.now() - startedAt, error: message, total: 0, results: [], facets: [] },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SearchPayload;
    return await executeSearch(body || {}, extractHeaderOverrides(req));
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const keyphrase = searchParams.get('q') || searchParams.get('keyphrase') || undefined;
  const limit = Number(searchParams.get('limit') || '24');
  const offset = Number(searchParams.get('offset') || '0');
  const sortField = searchParams.get('sortField')?.trim();
  const sortOrder = searchParams.get('sortOrder') === 'desc' ? 'desc' : 'asc';

  let facets: Record<string, string[]> | undefined;
  const facetsParam = searchParams.get('facets');
  if (facetsParam) {
    try {
      facets = JSON.parse(facetsParam);
    } catch {
      facets = undefined;
    }
  }

  return await executeSearch(
    {
      keyphrase,
      limit,
      offset,
      ...(sortField ? { sort: { name: sortField, order: sortOrder } } : {}),
      facets,
    },
    extractHeaderOverrides(req)
  );
}

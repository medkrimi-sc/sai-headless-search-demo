'use client';

import { useEffect, useState } from 'react';
import type { FacetResult } from '@sitecore-content-sdk/search';
import type { ContentKind } from '@/lib/sitecore-search';
import { buildSearchOverrideHeaders, getActiveSearchSource } from '@/lib/search-settings';
import ContentCard, {
  getContentPluralLabel,
  getDominantContentKind,
  getRecommendedHeading,
  type ContentCardItem,
} from './ContentCard';

interface CatalogFacet {
  name: string;
  values: string[];
}

interface SearchApiResult {
  id?: string;
  url?: string;
  partNumber?: string;
  name?: string;
  brand?: string;
  category?: string;
  modelNumber?: string;
  sku?: string;
  description?: string;
  price?: number | null;
  image?: string;
  contentType?: ContentKind;
  schemaType?: string;
  publishedAt?: string;
  startDate?: string;
  endDate?: string;
  location?: string;
  author?: string;
  ranking?: ContentCardItem['ranking'];
}

interface SearchApiResponse {
  configured?: boolean;
  error?: string;
  total?: number;
  results?: SearchApiResult[];
  facets?: FacetResult[];
}

const PAGE_SIZE = 24;

function toCatalogFacets(facets: FacetResult[]): CatalogFacet[] {
  return facets
    .map((f) => ({
      name: f.name,
      values: f.value
        .map((v) => String(v.text))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    }))
    .filter((f) => f.name && f.values.length > 0);
}

async function postSearch(
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ ok: boolean; data: SearchApiResponse }> {
  const activeSource = getActiveSearchSource();
  const res = await fetch('/api/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildSearchOverrideHeaders(activeSource),
    },
    signal,
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as SearchApiResponse;
  return { ok: res.ok && data.configured !== false && !data.error, data };
}

function mapSearchResult(r: SearchApiResult): ContentCardItem {
  return {
    id: r.id || Math.random().toString(36).slice(2),
    url: r.url || '#',
    name: r.name || 'Untitled',
    image: r.image || '',
    brand: r.brand || '',
    category: r.category || '',
    description: r.description || '',
    partNumber: r.partNumber || '',
    modelNumber: r.modelNumber || '',
    sku: r.sku || '',
    price: r.price ?? null,
    contentType: r.contentType || 'page',
    schemaType: r.schemaType || '',
    publishedAt: r.publishedAt || '',
    startDate: r.startDate || '',
    endDate: r.endDate || '',
    location: r.location || '',
    author: r.author || '',
    ranking: r.ranking,
  };
}

/**
 * Recommended content for the home page, loaded only from the active SitecoreAI Search source.
 * Nothing is bundled: without a configured source it shows how to connect one.
 */
export default function CatalogBrowser() {
  const [items, setItems] = useState<ContentCardItem[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'not-configured' | 'error'>('loading');

  const [facets, setFacets] = useState<CatalogFacet[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});

  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0);

  useEffect(() => {
    function sync() {
      setSelected({});
      setPage(1);
      setSettingsVersion((v) => v + 1);
    }
    window.addEventListener('search-settings-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('search-settings-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { ok, data } = await postSearch({ limit: 1, offset: 0 });
        if (cancelled) return;
        setFacets(ok && Array.isArray(data.facets) ? toCatalogFacets(data.facets) : []);
      } catch {
        if (!cancelled) setFacets([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [settingsVersion]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const facetsPayload: Record<string, string[]> = {};
        for (const [name, value] of Object.entries(selected)) {
          if (value) facetsPayload[name] = [value];
        }

        const { ok, data } = await postSearch(
          { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, facets: facetsPayload },
          controller.signal
        );
        if (ok) {
          const mapped = (data.results || []).map(mapSearchResult);
          setItems(mapped);
          setTotal(data.total ?? mapped.length);
          setStatus('ready');
          return;
        }
        setItems([]);
        setTotal(0);
        setStatus(data.configured === false ? 'not-configured' : 'error');
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setStatus('error');
      } finally {
        setLoading(false);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selected, page, settingsVersion]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Object.values(selected).some(Boolean);
  const dominantKind = getDominantContentKind(items);
  const sectionHeading = getRecommendedHeading(dominantKind);
  const pluralLabel = getContentPluralLabel(dominantKind);

  function setFacetValue(name: string, value: string) {
    setSelected((prev) => ({ ...prev, [name]: value }));
    setPage(1);
  }

  function resetFilters() {
    setSelected({});
    setPage(1);
  }

  return (
    <div>
      <h2 className="home-section-title">{sectionHeading}</h2>

      {facets.length > 0 && (
        <div className="filters">
          {facets.map((facet) => (
            <select
              key={facet.name}
              value={selected[facet.name] || ''}
              onChange={(e) => setFacetValue(facet.name, e.target.value)}
              className="filter-select"
              aria-label={`Filter by ${facet.name}`}
            >
              <option value="">
                All {facet.name} ({facet.values.length})
              </option>
              {facet.values.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          ))}
          {hasFilters && (
            <button type="button" onClick={resetFilters} className="btn-secondary">
              Clear
            </button>
          )}
        </div>
      )}

      {status === 'not-configured' ? (
        <p className="results-meta">
          No search source is connected yet. Open <a href="/settings/">Settings</a>, add the prospect&apos;s public
          website, generate its feed, and connect the SitecoreAI Search source to see its content here.
        </p>
      ) : status === 'error' ? (
        <p className="results-meta">Could not load content from the active search source. Check its IDs in Settings.</p>
      ) : (
        <p className="results-meta">
          {loading || status === 'loading'
            ? 'Loading...'
            : `Showing ${items.length} of ${total.toLocaleString('en-US')} ${pluralLabel} (via SitecoreAI Search API)`}
        </p>
      )}

      <ul className="product-grid">
        {items.map((item) => (
          <ContentCard key={item.id} item={item} />
        ))}
      </ul>

      {totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="btn-secondary"
          >
            ← Prev
          </button>
          <span>
            Page {page} of {totalPages.toLocaleString('en-US')}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="btn-secondary"
          >
            Next →
          </button>
        </nav>
      )}
    </div>
  );
}

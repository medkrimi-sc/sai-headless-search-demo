'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { FacetResult, FacetValue } from '@sitecore-content-sdk/search';
import { matchRuleNote, parseRuleNotes, type ExplainedResult } from '@/lib/merchandising';
import {
  buildSearchOverrideHeaders,
  getActiveSearchSource,
  loadSearchSettings,
} from '@/lib/search-settings';
import SitecoreSearchBar from './SitecoreSearchBar';
import ContentCard from './ContentCard';
import HighlightText from './HighlightText';

interface SearchApiResponse {
  configured: boolean;
  missingVars?: string[];
  error?: string;
  latencyMs?: number;
  total: number;
  limit: number;
  offset: number;
  results: ExplainedResult[];
  facets: FacetResult[];
  didYouMean?: string[];
  autoCorrectedQuery?: string | null;
  debug?: Record<string, unknown>;
}

const PAGE_SIZE = 24;

const SORT_OPTIONS = [
  { label: 'Relevance', value: '' },
  { label: 'Name (A → Z)', value: 'name:asc' },
  { label: 'Name (Z → A)', value: 'name:desc' },
  { label: 'Brand (A → Z)', value: 'brand:asc' },
  { label: 'Price (Low → High)', value: 'listPriceUsd:asc' },
  { label: 'Price (High → Low)', value: 'listPriceUsd:desc' },
];

interface FacetTreeNode {
  label: string;
  path: string;
  count: number;
  rawValues: string[];
  children: FacetTreeNode[];
}

function buildFacetTree(values: FacetValue[]): FacetTreeNode[] {
  interface MutableNode {
    label: string;
    path: string;
    count: number;
    rawValues: Set<string>;
    childrenMap: Map<string, MutableNode>;
  }

  const rootMap = new Map<string, MutableNode>();

  for (const fv of values) {
    const raw = String(fv.text);
    const parts = raw.split('>').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) continue;

    let currentMap = rootMap;
    let currentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      currentPath = currentPath ? `${currentPath}>${part}` : part;
      let node = currentMap.get(part);
      if (!node) {
        node = {
          label: part,
          path: currentPath,
          count: 0,
          rawValues: new Set<string>(),
          childrenMap: new Map<string, MutableNode>(),
        };
        currentMap.set(part, node);
      }
      node.count += fv.count;
      node.rawValues.add(raw);
      currentMap = node.childrenMap;
    }
  }

  function toNodes(map: Map<string, MutableNode>): FacetTreeNode[] {
    return Array.from(map.values())
      .map((n) => ({
        label: n.label,
        path: n.path,
        count: n.count,
        rawValues: Array.from(n.rawValues),
        children: toNodes(n.childrenMap),
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }

  return toNodes(rootMap);
}

function NestedFacetTree({
  facetName,
  nodes,
  selected,
  onToggleValues,
  depth = 0,
  forceOpen = false,
  highlightQuery = '',
}: {
  facetName: string;
  nodes: FacetTreeNode[];
  selected: string[];
  onToggleValues: (facetName: string, values: string[]) => void;
  depth?: number;
  forceOpen?: boolean;
  highlightQuery?: string;
}) {
  return (
    <ul className={depth === 0 ? 'facet-list facet-tree' : 'facet-tree-children'}>
      {nodes.map((node) => {
        const selectedCount = node.rawValues.filter((v) => selected.includes(v)).length;
        const allSelected = selectedCount === node.rawValues.length && node.rawValues.length > 0;
        const someSelected = selectedCount > 0 && !allSelected;
        const hasChildren = node.children.length > 0;

        if (!hasChildren) {
          return (
            <li key={node.path} className="facet-item">
              <label className="facet-label">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => onToggleValues(facetName, node.rawValues)}
                />
                <span className="facet-text" title={node.label}>
                  <HighlightText text={node.label} query={highlightQuery} className="facet-highlight" />
                </span>
                <span className="facet-count">{node.count}</span>
              </label>
            </li>
          );
        }

        return (
          <li key={node.path} className="facet-tree-branch">
            <details key={`${node.path}-${forceOpen ? 'open' : 'std'}`} open={forceOpen || someSelected || allSelected}>
              <summary className="facet-tree-summary">
                <label className="facet-label" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected;
                    }}
                    onChange={() => onToggleValues(facetName, node.rawValues)}
                  />
                  <span className="facet-text" title={node.label}>
                    <HighlightText text={node.label} query={highlightQuery} className="facet-highlight" />
                  </span>
                  <span className="facet-count">{node.count}</span>
                </label>
              </summary>
              <NestedFacetTree
                facetName={facetName}
                nodes={node.children}
                selected={selected}
                onToggleValues={onToggleValues}
                depth={depth + 1}
                forceOpen={forceOpen}
                highlightQuery={highlightQuery}
              />
            </details>
          </li>
        );
      })}
    </ul>
  );
}

export default function SearchExperience() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialQ = searchParams.get('q') || '';
  const initialSort = searchParams.get('sort') || '';
  const initialPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);

  const [keyphrase, setKeyphrase] = useState(initialQ);
  const [sortValue, setSortValue] = useState(initialSort);
  const [page, setPage] = useState(initialPage);
  const [selectedFacets, setSelectedFacets] = useState<Record<string, string[]>>({});
  const [facetQueries, setFacetQueries] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState('');
  const [total, setTotal] = useState(0);
  const [results, setResults] = useState<ExplainedResult[]>([]);
  const [facets, setFacets] = useState<FacetResult[]>([]);
  const [didYouMean, setDidYouMean] = useState<string[]>([]);
  const [autoCorrectedQuery, setAutoCorrectedQuery] = useState<string | null>(null);
  const [showDebug, setShowDebug] = useState(false);
  const [activeSourceName, setActiveSourceName] = useState('');
  const [debugPayload, setDebugPayload] = useState<{
    latencyMs?: number;
    debug?: Record<string, unknown>;
    facetCount?: number;
  } | null>(null);
  const [settingsVersion, setSettingsVersion] = useState(0);

  // Listen for browser settings updates (e.g. switching sources)
  useEffect(() => {
    function sync() {
      const s = loadSearchSettings();
      setShowDebug(s.showDebug);
      setActiveSourceName(getActiveSearchSource(s)?.name || '');
      setSettingsVersion((v) => v + 1);
    }
    sync();
    window.addEventListener('search-settings-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('search-settings-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Sync URL query params when navigating from header / browser back
  useEffect(() => {
    setKeyphrase(searchParams.get('q') || '');
    setSortValue(searchParams.get('sort') || '');
    setPage(Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1));
  }, [searchParams]);

  const syncUrl = useCallback(
    (nextQ: string, nextSort: string, nextPage: number) => {
      const params = new URLSearchParams();
      if (nextQ.trim()) params.set('q', nextQ.trim());
      if (nextSort) params.set('sort', nextSort);
      if (nextPage > 1) params.set('page', String(nextPage));
      const qs = params.toString();
      router.replace(qs ? `/search/?${qs}` : '/search/', { scroll: false });
    },
    [router]
  );

  // Execute SitecoreAI Content SDK SearchService.search() via /api/search
  useEffect(() => {
    const controller = new AbortController();
    async function runSearch() {
      setLoading(true);
      setError('');
      try {
        let sort: { name: string; order: 'asc' | 'desc' } | undefined;
        if (sortValue && sortValue.includes(':')) {
          const [name, order] = sortValue.split(':');
          sort = { name, order: order === 'desc' ? 'desc' : 'asc' };
        }

        const activeSource = getActiveSearchSource();
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildSearchOverrideHeaders(activeSource),
          },
          signal: controller.signal,
          body: JSON.stringify({
            keyphrase: keyphrase.trim() || undefined,
            limit: PAGE_SIZE,
            offset: (page - 1) * PAGE_SIZE,
            ...(sort ? { sort } : {}),
            facets: selectedFacets,
          }),
        });

        const data = (await res.json()) as SearchApiResponse;
        setConfigured(data.configured !== false);
        if (data.error) setError(data.error);
        setTotal(data.total || 0);
        // Add the rule names the presenter set for this source in Settings
        const notes = parseRuleNotes(activeSource?.ruleNotes);
        const offsetBase = (data.offset ?? 0) + 1;
        setResults(
          (Array.isArray(data.results) ? data.results : []).map((r, i) => {
            const note = notes.length ? matchRuleNote(notes, r.url, r.name) : null;
            if (!note) return r;
            const ranking = r.ranking
              ? { ...r.ranking }
              : note.kind
                ? { kind: note.kind, position: offsetBase + i, reason: 'Marked as placed by this rule in Settings.' }
                : undefined;
            return ranking ? { ...r, ranking: { ...ranking, ruleName: note.label } } : r;
          })
        );
        setFacets(Array.isArray(data.facets) ? data.facets : []);
        setDidYouMean(Array.isArray(data.didYouMean) ? data.didYouMean : []);
        setAutoCorrectedQuery(data.autoCorrectedQuery || null);
        setDebugPayload({
          latencyMs: data.latencyMs,
          debug: data.debug,
          facetCount: Array.isArray(data.facets) ? data.facets.length : 0,
        });
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError') {
          setError('Unable to reach search API.');
        }
      } finally {
        setLoading(false);
      }
    }

    runSearch();
    return () => controller.abort();
  }, [keyphrase, sortValue, page, selectedFacets, settingsVersion]);

  function handleNewSearch(nextQ: string) {
    setKeyphrase(nextQ);
    setPage(1);
    syncUrl(nextQ, sortValue, 1);
  }

  function handleSortChange(nextSort: string) {
    setSortValue(nextSort);
    setPage(1);
    syncUrl(keyphrase, nextSort, 1);
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    syncUrl(keyphrase, sortValue, nextPage);
  }

  function toggleFacetValue(facetName: string, rawVal: string | number | boolean) {
    toggleFacetValues(facetName, [String(rawVal)]);
  }

  function toggleFacetValues(facetName: string, rawVals: string[]) {
    setSelectedFacets((prev) => {
      const existing = prev[facetName] || [];
      const allPresent = rawVals.every((v) => existing.includes(v));
      const next = allPresent
        ? existing.filter((v) => !rawVals.includes(v))
        : Array.from(new Set([...existing, ...rawVals]));
      const updated = { ...prev };
      if (next.length > 0) {
        updated[facetName] = next;
      } else {
        delete updated[facetName];
      }
      return updated;
    });
    setPage(1);
  }

  function clearAllFacets() {
    setSelectedFacets({});
    setPage(1);
  }

  const activeFilterChips = Object.entries(selectedFacets).flatMap(([facetName, vals]) =>
    vals.map((val) => ({ facetName, val }))
  );
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <SitecoreSearchBar
        initialQuery={keyphrase}
        onSubmitQuery={handleNewSearch}
        placeholder="Search across indexed content..."
      />

      {!configured && (
        <div className="config-banner">
          <strong>SitecoreAI Search is not configured yet.</strong>
          <p style={{ margin: '0.4rem 0 0' }}>
            <Link href="/settings/">Open Search settings →</Link> to save your Sitecore Edge context ID and Search
            source ID in this browser (no <code>.env.local</code> needed).
          </p>
        </div>
      )}

      {error && (
        <div className="error-banner" role="alert">
          <strong>Search error:</strong> {error}
        </div>
      )}

      <div className="search-layout">
        <aside className="facets-sidebar" aria-label="Search filters">
          <div className="facets-header">
            <h2>Filters</h2>
            {activeFilterChips.length > 0 && (
              <button type="button" onClick={clearAllFacets} className="btn-link">
                Clear all
              </button>
            )}
          </div>

          {facets.length === 0 ? (
            <p className="results-meta">
              {loading ? 'Loading facets...' : 'No facets available for this query.'}
            </p>
          ) : (
            facets.map((facet) => {
              const selected = selectedFacets[facet.name] || [];
              const values = facet.value || [];
              const isHierarchical = values.some((fv) => String(fv.text).includes('>'));
              const query = (facetQueries[facet.name] || '').trim().toLowerCase();
              const filteredValues = query
                ? values.filter((fv) => String(fv.text).toLowerCase().includes(query))
                : values;

              return (
                <details key={facet.name} open className="facet-group">
                  <summary className="facet-title">{facet.name}</summary>
                  {values.length >= 2 && (
                    <div className="facet-search-wrap">
                      <input
                        type="search"
                        value={facetQueries[facet.name] || ''}
                        onChange={(e) =>
                          setFacetQueries((prev) => ({
                            ...prev,
                            [facet.name]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && filteredValues.length > 0) {
                            e.preventDefault();
                            toggleFacetValue(facet.name, filteredValues[0].text);
                          }
                        }}
                        placeholder={`Filter ${facet.name}...`}
                        aria-label={`Filter ${facet.name} options`}
                        className="facet-search-input"
                      />
                    </div>
                  )}
                  {filteredValues.length === 0 ? (
                    <p className="facet-empty">No matches for &ldquo;{facetQueries[facet.name]}&rdquo;</p>
                  ) : isHierarchical ? (
                    <NestedFacetTree
                      facetName={facet.name}
                      nodes={buildFacetTree(filteredValues)}
                      selected={selected}
                      onToggleValues={toggleFacetValues}
                      forceOpen={Boolean(query)}
                      highlightQuery={query}
                    />
                  ) : (
                    <ul className="facet-list">
                      {filteredValues.map((fv) => {
                        const textStr = String(fv.text);
                        const checked = selected.includes(textStr);
                        return (
                          <li key={textStr} className="facet-item">
                            <label className="facet-label">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleFacetValue(facet.name, fv.text)}
                              />
                              <span className="facet-text">
                                <HighlightText text={textStr} query={query} className="facet-highlight" />
                              </span>
                              <span className="facet-count">{fv.count}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </details>
              );
            })
          )}
        </aside>

        <section className="search-results-col">
          <div className="search-toolbar">
            <div className="results-meta" style={{ margin: 0 }}>
              {loading
                ? 'Searching...'
                : `${total.toLocaleString('en-US')} result${total === 1 ? '' : 's'}${
                    keyphrase.trim() ? ` for "${keyphrase.trim()}"` : ''
                  }`}
            </div>
            <div className="sort-control">
              <label htmlFor="sort-select">Sort by:</label>
              <select
                id="sort-select"
                value={sortValue}
                onChange={(e) => handleSortChange(e.target.value)}
                className="filter-select"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(keyphrase.trim() || activeFilterChips.length > 0) && (
            <div className="active-chips" aria-label="Active search and filters">
              {keyphrase.trim() && (
                <button
                  type="button"
                  className="chip keyword-chip"
                  onClick={() => handleNewSearch('')}
                  aria-label={`Remove search keyword ${keyphrase.trim()}`}
                >
                  <span>
                    Keyword: <strong>{keyphrase.trim()}</strong>
                  </span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {activeFilterChips.map(({ facetName, val }) => (
                <button
                  key={`${facetName}:${val}`}
                  type="button"
                  className="chip"
                  onClick={() => toggleFacetValue(facetName, val)}
                >
                  <span>
                    {facetName}: <strong>{val}</strong>
                  </span>
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}

          {(autoCorrectedQuery || didYouMean.length > 0) && !loading && (
            <div className="did-you-mean-banner" role="status">
              {autoCorrectedQuery && (
                <span className="did-you-mean-corrected">
                  <strong className="did-you-mean-heading">
                    Did you mean &ldquo;{autoCorrectedQuery}&rdquo;?
                  </strong>
                  <span>
                    Showing results for &ldquo;{autoCorrectedQuery}&rdquo; instead of &ldquo;{keyphrase}&rdquo;.
                  </span>
                </span>
              )}
              {didYouMean.filter((s) => s !== autoCorrectedQuery).length > 0 && (
                <span className="did-you-mean-list">
                  <span>Did you mean:</span>
                  {didYouMean
                    .filter((s) => s !== autoCorrectedQuery)
                    .map((term) => (
                      <button
                        key={term}
                        type="button"
                        className="did-you-mean-btn"
                        onClick={() => handleNewSearch(term)}
                      >
                        {term}
                      </button>
                    ))}
                </span>
              )}
            </div>
          )}

          {!loading && configured && results.length === 0 && !error ? (
            <div className="pdp-box">
              <p style={{ margin: 0 }}>
                No results matched your search. Try a different keyword or clear active filters.
              </p>
            </div>
          ) : (
            <ul className="product-grid">
              {results.map((item) => (
                <ContentCard key={item.id} item={item} highlightQuery={autoCorrectedQuery || keyphrase} />
              ))}
            </ul>
          )}

          {totalPages > 1 && (
            <nav className="pagination" aria-label="Search pagination">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => handlePageChange(Math.max(1, page - 1))}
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
                onClick={() => handlePageChange(Math.min(totalPages, page + 1))}
                className="btn-secondary"
              >
                Next →
              </button>
            </nav>
          )}
        </section>
      </div>

      {showDebug && debugPayload && configured && (
        <details className="debug-panel" style={{ marginTop: '2rem' }}>
          <summary>
            Search debug info{activeSourceName ? ` · Source: ${activeSourceName}` : ''}
            {debugPayload.latencyMs != null ? ` · ${debugPayload.latencyMs}ms` : ''}
            {debugPayload.facetCount != null ? ` · ${debugPayload.facetCount} facets` : ''}
          </summary>
          <pre className="debug-pre">{JSON.stringify(debugPayload, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

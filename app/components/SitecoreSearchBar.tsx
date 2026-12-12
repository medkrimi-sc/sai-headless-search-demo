'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { QuerySuggestionItem } from '@sitecore-content-sdk/search';
import type { NormalizedSearchResult } from '@/lib/sitecore-search';
import { buildSearchOverrideHeaders, getActiveSearchSource } from '@/lib/search-settings';
import { getContentPluralLabel, getDominantContentKind } from './ContentCard';

interface SuggestApiResponse {
  configured: boolean;
  missingVars?: string[];
  error?: string;
  querySuggestions: QuerySuggestionItem[];
  previewResults: NormalizedSearchResult[];
}

export default function SitecoreSearchBar({
  initialQuery = '',
  onSubmitQuery,
  placeholder = 'Search...',
}: {
  initialQuery?: string;
  onSubmitQuery?: (query: string) => void;
  placeholder?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [suggestions, setSuggestions] = useState<QuerySuggestionItem[]>([]);
  const [previews, setPreviews] = useState<NormalizedSearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Fetch SitecoreAI Content SDK suggest() results (querySuggestions + previewResults)
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setPreviews([]);
      setLoading(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(trimmed)}`, {
          headers: buildSearchOverrideHeaders(getActiveSearchSource()),
          signal: controller.signal,
        });
        const data = (await res.json()) as SuggestApiResponse;
        setConfigured(data.configured !== false);
        setSuggestions(Array.isArray(data.querySuggestions) ? data.querySuggestions : []);
        setPreviews(Array.isArray(data.previewResults) ? data.previewResults.slice(0, 6) : []);
        setActiveIndex(-1);
      } catch {
        // Ignore aborted requests
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // Inline autocomplete ghost text when top suggestion extends current query
  const topSuggestion = suggestions[0]?.queryPlusText || suggestions[0]?.text || '';
  const ghostCompletion =
    query.trim().length >= 2 &&
    topSuggestion &&
    topSuggestion.toLowerCase().startsWith(query.toLowerCase()) &&
    topSuggestion.length > query.length
      ? topSuggestion
      : '';

  function triggerSearch(targetQuery: string) {
    const q = targetQuery.trim();
    setOpen(false);
    if (onSubmitQuery) {
      onSubmitQuery(q);
    } else {
      router.push(q ? `/search/?q=${encodeURIComponent(q)}` : '/search/');
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (activeIndex >= 0 && activeIndex < suggestions.length) {
      const chosen = suggestions[activeIndex].queryPlusText || suggestions[activeIndex].text;
      setQuery(chosen);
      triggerSearch(chosen);
      return;
    }
    triggerSearch(query);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Tab' && ghostCompletion) {
      e.preventDefault();
      setQuery(ghostCompletion);
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    }
  }

  const showDropdown =
    open &&
    query.trim().length >= 2 &&
    (loading || suggestions.length > 0 || previews.length > 0 || !configured);

  return (
    <div ref={containerRef} className="big-search-wrap">
      <form onSubmit={handleSubmit} className="big-search-form" role="search">
        <div className="big-search-input-wrap">
          {ghostCompletion && (
            <div className="big-search-ghost" aria-hidden="true">
              <span className="big-search-ghost-typed">{query}</span>
              <span className="big-search-ghost-rest">{ghostCompletion.slice(query.length)}</span>
            </div>
          )}
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label="Search"
            aria-autocomplete="both"
            autoComplete="off"
            className="big-search-input"
          />
        </div>
        <button type="submit" className="big-search-btn">
          Search
        </button>
      </form>

      {showDropdown && (
        <div className="search-dropdown" role="region" aria-label="Search suggestions and previews">
          {!configured ? (
            <div className="search-dropdown-notice">
              SitecoreAI Search is not configured yet.{' '}
              <Link href="/settings/" onClick={() => setOpen(false)}>
                Configure in Search settings →
              </Link>
            </div>
          ) : loading && suggestions.length === 0 && previews.length === 0 ? (
            <div className="search-dropdown-notice">Searching suggestions &amp; previews...</div>
          ) : (
            <div className="search-dropdown-grid">
              {suggestions.length > 0 && (
                <div className="search-suggestions-col">
                  <div className="search-dropdown-heading">Suggestions</div>
                  <ul className="search-suggestions-list" role="listbox">
                    {suggestions.map((item, idx) => {
                      const full = item.queryPlusText || item.text;
                      return (
                        <li key={`${full}-${idx}`} role="option" aria-selected={idx === activeIndex}>
                          <button
                            type="button"
                            className={`search-suggestion-btn${idx === activeIndex ? ' active' : ''}`}
                            onClick={() => {
                              setQuery(full);
                              triggerSearch(full);
                            }}
                          >
                            <span className="search-suggestion-icon">⌕</span>
                            <span>{full}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {previews.length > 0 && (
                <div className="search-previews-col">
                  <div className="search-dropdown-heading">
                    {(() => {
                      const label = getContentPluralLabel(getDominantContentKind(previews));
                      return label === 'items' ? 'Top results' : `Top ${label}`;
                    })()}
                  </div>
                  <ul className="search-previews-list">
                    {previews.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={item.url}
                          className="search-preview-card"
                          onClick={() => setOpen(false)}
                        >
                          <div className="search-preview-thumb-wrap">
                            {item.image ? (
                              <img src={item.image} alt={item.name} className="search-preview-thumb" />
                            ) : (
                              <div className="search-preview-placeholder">No Img</div>
                            )}
                          </div>
                          <div className="search-preview-body">
                            {item.brand && <span className="badge badge-brand">{item.brand}</span>}
                            <strong className="search-preview-name">{item.name}</strong>
                            <div className="search-preview-meta">
                              {item.partNumber && <span>Part #{item.partNumber}</span>}
                              {item.price != null && (
                                <span>
                                  ${item.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              )}
                            </div>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="search-dropdown-footer">
            <button
              type="button"
              className="search-view-all-btn"
              onClick={() => triggerSearch(query)}
            >
              View all search results for &ldquo;{query.trim()}&rdquo; →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

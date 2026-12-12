'use client';

import { useEffect, useMemo, useState } from 'react';
import { loadSearchSettings } from '@/lib/search-settings';
import { CONTENT_TYPES, type ProspectContentType } from '@/lib/prospect-types';

interface FeedPreviewItem {
  url: string;
  title: string;
  type: string;
  contentType: string;
  description: string;
  image: string | null;
  price: number | null;
  schemaType?: string | null;
  attributes?: Record<string, unknown>;
}

const PREVIEW_ITEMS = 12;

interface FeedPreview {
  count: number;
  discoveredCount: number;
  durationMs: number;
  discovery: string;
  mix: Array<[string, number]>;
  items: FeedPreviewItem[];
}

function countByType(items: FeedPreviewItem[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const i of items) {
    const label = i.contentType || i.type || 'Page';
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
}

interface SitemapPreview {
  count: number;
  sample: string[];
}

export default function FeedBuilder() {
  const [origin, setOrigin] = useState('');
  const [website, setWebsite] = useState('');
  const [contentType, setContentType] = useState<ProspectContentType>('all');
  const [pathFilter, setPathFilter] = useState('');
  const [limit, setLimit] = useState(50);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [loadingXml, setLoadingXml] = useState(false);
  const [feedPreview, setFeedPreview] = useState<FeedPreview | null>(null);
  const [xmlPreview, setXmlPreview] = useState<SitemapPreview | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
    const settings = loadSearchSettings();
    const active = settings.sources.find((s) => s.id === settings.activeSourceId);
    if (active?.websiteUrl) setWebsite(active.websiteUrl);
  }, []);

  const query = useMemo(() => {
    const params = new URLSearchParams({
      url: website.trim(),
      type: contentType,
      limit: String(limit),
    });
    if (pathFilter.trim()) params.set('path', pathFilter.trim());
    return params.toString();
  }, [website, contentType, limit, pathFilter]);

  const hasWebsite = website.trim().length > 0;
  const feedUrl = origin && hasWebsite ? `${origin}/api/feed/?${query}` : '';
  const sitemapUrl = origin && hasWebsite ? `${origin}/api/sitemap/?${query}` : '';

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(`${label} copied to clipboard.`);
    } catch {
      setStatus(`${label}: ${text}`);
    }
  }

  async function previewFeed() {
    if (!hasWebsite) {
      setStatus('Enter a prospect website URL first.');
      return;
    }
    setLoadingFeed(true);
    setStatus('Crawling prospect site and reading metadata… this can take up to 40 seconds.');
    setFeedPreview(null);
    try {
      const res = await fetch(`/api/feed/?${query}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setStatus(data.error || 'Feed request failed.');
        return;
      }
      setFeedPreview({
        count: data.count,
        discoveredCount: data.source?.discoveredCount ?? data.count,
        durationMs: data.durationMs,
        discovery: data.source?.discovery ?? 'unknown',
        mix: countByType(data.items || []),
        items: (data.items || []).slice(0, PREVIEW_ITEMS).map((i: FeedPreviewItem) => ({
          url: i.url,
          title: i.title,
          type: i.type,
          contentType: i.contentType || i.type,
          description: i.description,
          image: i.image,
          price: i.price,
          schemaType: i.schemaType,
          attributes: i.attributes,
        })),
      });
      setStatus(
        data.count > 0
          ? `Feed generated: ${data.count} items (${data.source?.discoveredCount ?? data.count} discovered).`
          : 'No matching content found. Try a different content type or path filter.'
      );
    } catch {
      setStatus('Could not reach the feed endpoint (the crawl may have timed out). Try a lower max items.');
    } finally {
      setLoadingFeed(false);
    }
  }

  async function previewSitemap() {
    if (!hasWebsite) {
      setStatus('Enter a prospect website URL first.');
      return;
    }
    setLoadingXml(true);
    setStatus('Discovering URLs for the XML sitemap…');
    setXmlPreview(null);
    try {
      const res = await fetch(`/api/sitemap/?${query}`, { cache: 'no-store' });
      const text = await res.text();
      if (!res.ok) {
        let message = 'Sitemap request failed.';
        try {
          message = JSON.parse(text).error || message;
        } catch {
          // non-JSON error body
        }
        setStatus(message);
        return;
      }
      const locs = Array.from(text.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
      setXmlPreview({ count: locs.length, sample: locs.slice(0, 8) });
      setStatus(
        locs.length > 0
          ? `Sitemap generated: ${locs.length} URLs (source: ${res.headers.get('X-Discovery-Source') || 'unknown'}).`
          : 'No matching URLs found. Try a different content type or path filter.'
      );
    } catch {
      setStatus('Could not reach the sitemap endpoint (the crawl may have timed out).');
    } finally {
      setLoadingXml(false);
    }
  }

  return (
    <details className="settings-page feed-builder">
      <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
        <div className="settings-eyebrow">FEEDS &amp; SITEMAPS</div>
        <h2 className="settings-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Prospect feed &amp; sitemap</span>
          <span className="settings-note" style={{ fontWeight: 500 }}>Click to expand ▾</span>
        </h2>
      </summary>
      <p className="settings-subtitle" style={{ marginTop: '0.5rem' }}>
        Enter any brand&apos;s website. The generator discovers its products, events, blog or news pages and produces a
        JSON feed and an XML sitemap you can point a SitecoreAI Content Source at.
      </p>

      <hr className="settings-divider" />

      <div className="settings-form">
        <div className="settings-field">
          <label htmlFor="feed-website">Prospect website</label>
          <input
            id="feed-website"
            type="text"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://www.example.com"
            className="settings-input settings-input-mono"
          />
        </div>

        <div className="settings-row">
          <div className="settings-field">
            <label htmlFor="feed-type">Content type</label>
            <select
              id="feed-type"
              value={contentType}
              onChange={(e) => setContentType(e.target.value as ProspectContentType)}
              className="settings-input"
            >
              {CONTENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-field">
            <label htmlFor="feed-path">Path filter (optional)</label>
            <input
              id="feed-path"
              type="text"
              value={pathFilter}
              onChange={(e) => setPathFilter(e.target.value)}
              placeholder="e.g. /us/en/events"
              className="settings-input settings-input-mono"
            />
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-field">
            <label htmlFor="feed-limit">Max items</label>
            <input
              id="feed-limit"
              type="number"
              min={1}
              max={1000}
              value={limit}
              onChange={(e) => setLimit(Math.max(1, Math.min(1000, parseInt(e.target.value, 10) || 1)))}
              className="settings-input"
            />
          </div>
          <div className="settings-field">
            <span className="settings-note">
              Both JSON feed and XML sitemap support up to 1,000 items/URLs.
            </span>
          </div>
        </div>

        <div className="feed-endpoint">
          <div className="feed-endpoint-head">
            <strong>JSON feed</strong>
            <span className="settings-note">
              Title, URL, content type, description and image on every item, plus the page&apos;s structured data as
              published (product attributes, offers, ratings, article metadata) when it has any
            </span>
          </div>
          <div className="brand-grab-url-row">
            <input
              readOnly
              value={feedUrl}
              placeholder="Enter a prospect website to generate the feed URL"
              aria-label="JSON feed URL"
              className="settings-input settings-input-mono"
              style={{ flex: 1 }}
            />
            <button type="button" className="btn-outline" disabled={!feedUrl} onClick={() => copy(feedUrl, 'JSON feed URL')}>
              Copy
            </button>
            <button type="button" className="btn-outline" disabled={loadingFeed || !hasWebsite} onClick={previewFeed}>
              {loadingFeed ? 'Crawling...' : 'Preview'}
            </button>
          </div>
        </div>

        <div className="feed-endpoint">
          <div className="feed-endpoint-head">
            <strong>XML sitemap</strong>
            <span className="settings-note">Standard sitemaps.org 0.9 with lastmod when the site provides it</span>
          </div>
          <div className="brand-grab-url-row">
            <input
              readOnly
              value={sitemapUrl}
              placeholder="Enter a prospect website to generate the sitemap URL"
              aria-label="XML sitemap URL"
              className="settings-input settings-input-mono"
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn-outline"
              disabled={!sitemapUrl}
              onClick={() => copy(sitemapUrl, 'XML sitemap URL')}
            >
              Copy
            </button>
            <button type="button" className="btn-outline" disabled={loadingXml || !hasWebsite} onClick={previewSitemap}>
              {loadingXml ? 'Discovering...' : 'Preview'}
            </button>
          </div>
        </div>

        {status && (
          <p className="settings-status" role="status">
            {status}
          </p>
        )}

        {feedPreview && (
          <div className="feed-preview">
            <p className="settings-note">
              {feedPreview.count} items · {feedPreview.discoveredCount} discovered · via {feedPreview.discovery} ·{' '}
              {(feedPreview.durationMs / 1000).toFixed(1)}s
            </p>
            {feedPreview.mix.length > 0 && (
              <p className="feed-preview-mix">
                {feedPreview.mix.map(([label, n]) => (
                  <span key={label} className="feed-type-tag">
                    {label} · {n}
                  </span>
                ))}
              </p>
            )}
            <ul className="feed-card-list">
              {feedPreview.items.map((item) => (
                <li key={item.url} className="feed-card">
                  <div className="feed-card-image">
                    {item.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      <span>No image</span>
                    )}
                  </div>
                  <div className="feed-card-body">
                    <div className="feed-card-head">
                      <a href={item.url} target="_blank" rel="noreferrer" className="feed-card-title">
                        {item.title}
                      </a>
                      <span className="feed-type-tag">{item.contentType}</span>
                      {item.price != null && <span className="feed-preview-price">${item.price.toFixed(2)}</span>}
                    </div>
                    {item.description && <p className="feed-card-desc">{item.description}</p>}
                    {item.attributes && Object.keys(item.attributes).length > 0 ? (
                      <details className="feed-card-attrs">
                        <summary>
                          Structured data{item.schemaType ? ` (${item.schemaType})` : ''} ·{' '}
                          {Object.keys(item.attributes).length} attributes
                        </summary>
                        <dl>
                          {Object.entries(item.attributes)
                            .slice(0, 40)
                            .map(([k, v]) => (
                              <div key={k}>
                                <dt>{k}</dt>
                                <dd>{Array.isArray(v) ? v.join(', ') : String(v)}</dd>
                              </div>
                            ))}
                        </dl>
                      </details>
                    ) : (
                      <span className="settings-note">No structured data on this page (title, description and image only)</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {feedPreview.count > feedPreview.items.length && (
              <p className="settings-note">
                Showing the first {feedPreview.items.length} of {feedPreview.count} items. Copy the JSON feed URL for all of them.
              </p>
            )}
          </div>
        )}

        {xmlPreview && (
          <div className="feed-preview">
            <p className="settings-note">{xmlPreview.count} URLs in sitemap (first {xmlPreview.sample.length} shown)</p>
            <ul className="feed-preview-list">
              {xmlPreview.sample.map((loc) => (
                <li key={loc}>
                  <a href={loc} target="_blank" rel="noreferrer">
                    {loc}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

      </div>
    </details>
  );
}

import Link from 'next/link';
import type { ContentKind } from '@/lib/sitecore-search';
import HighlightText from './HighlightText';
import RankBadge, { type RankingInfo } from './RankBadge';

export interface ContentCardItem {
  id: string;
  url: string;
  name: string;
  image?: string;
  brand?: string;
  category?: string;
  description?: string;
  partNumber?: string;
  modelNumber?: string;
  sku?: string;
  price?: number | null;
  attachmentCount?: number;
  contentType?: ContentKind;
  schemaType?: string;
  publishedAt?: string;
  startDate?: string;
  endDate?: string;
  location?: string;
  author?: string;
  /** Set when a pin or boost rule placed this result (see lib/merchandising.ts). */
  ranking?: RankingInfo;
}

function formatDisplayDate(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatEventRange(start?: string, end?: string): string {
  const s = formatDisplayDate(start);
  const e = formatDisplayDate(end);
  if (s && e && s !== e) return `${s} – ${e}`;
  return s || e || '';
}

export function getDominantContentKind(items: Array<{ contentType?: ContentKind }>): ContentKind {
  if (items.length === 0) return 'page';
  const counts: Record<ContentKind, number> = {
    product: 0,
    event: 0,
    article: 0,
    news: 0,
    page: 0,
  };
  for (const item of items) {
    const k = item.contentType || 'page';
    counts[k] = (counts[k] || 0) + 1;
  }
  const ranked = (['product', 'event', 'article', 'news', 'page'] as ContentKind[]).sort(
    (a, b) => counts[b] - counts[a]
  );
  return counts[ranked[0]] > 0 ? ranked[0] : 'page';
}

export function getRecommendedHeading(kind: ContentKind): string {
  switch (kind) {
    case 'product':
      return 'Recommended Products';
    case 'event':
      return 'Recommended Events';
    case 'article':
      return 'Recommended Articles';
    case 'news':
      return 'Recommended News';
    default:
      return 'Recommended Content';
  }
}

export function getContentPluralLabel(kind: ContentKind): string {
  switch (kind) {
    case 'product':
      return 'products';
    case 'event':
      return 'events';
    case 'article':
      return 'articles';
    case 'news':
      return 'news items';
    default:
      return 'items';
  }
}

export default function ContentCard({
  item,
  highlightQuery,
}: {
  item: ContentCardItem;
  highlightQuery?: string;
}) {
  const kind: ContentKind = item.contentType || 'page';
  const href = item.url || '#';
  const isExternal = /^https?:\/\//i.test(href);

  const linkProps = isExternal
    ? { target: '_blank', rel: 'noreferrer' }
    : {};

  // 1. EVENT CARD: Big cover image + highlighted date badge + location
  if (kind === 'event') {
    const dateLabel = formatEventRange(item.startDate, item.endDate) || formatDisplayDate(item.publishedAt);
    return (
      <li className={`product-card content-card-event${item.ranking ? ` rank-card rank-card-${item.ranking.kind}` : ''}`}>
        <RankBadge ranking={item.ranking} />
        <Link href={href} className="product-card-link" {...linkProps}>
          <div className="content-cover-wrap content-cover-event">
            {item.image ? (
              <img src={item.image} alt={item.name} loading="lazy" className="content-cover-img" />
            ) : (
              <div className="product-thumb-placeholder">Event</div>
            )}
            {dateLabel && <span className="event-date-pill">{dateLabel}</span>}
          </div>
          <div className="product-card-body">
            <div className="product-badges">
              <span className="badge badge-brand">Event</span>
              {item.category && <span className="badge badge-cat">{item.category}</span>}
            </div>
            <strong className="product-name">
              <HighlightText text={item.name} query={highlightQuery} />
            </strong>
            {item.location && (
              <div className="event-location-row">
                <strong>Location:</strong> <HighlightText text={item.location} query={highlightQuery} />
              </div>
            )}
            {item.description && (
              <p className="search-result-desc">
                <HighlightText text={item.description} query={highlightQuery} />
              </p>
            )}
            {dateLabel && (
              <div className="product-meta">
                <span className="product-meta-item event-date-meta">
                  <strong>Date:</strong> {dateLabel}
                </span>
              </div>
            )}
          </div>
        </Link>
      </li>
    );
  }

  // 2. ARTICLE / NEWS CARD: Wide editorial cover + published date + author + excerpt
  if (kind === 'article' || kind === 'news') {
    const dateLabel = formatDisplayDate(item.publishedAt);
    const badgeLabel = kind === 'news' ? 'News' : 'Article';
    return (
      <li className={`product-card content-card-article${item.ranking ? ` rank-card rank-card-${item.ranking.kind}` : ''}`}>
        <RankBadge ranking={item.ranking} />
        <Link href={href} className="product-card-link" {...linkProps}>
          <div className="content-cover-wrap content-cover-article">
            {item.image ? (
              <img src={item.image} alt={item.name} loading="lazy" className="content-cover-img" />
            ) : (
              <div className="product-thumb-placeholder">{badgeLabel}</div>
            )}
          </div>
          <div className="product-card-body">
            <div className="product-badges">
              <span className="badge badge-brand">{item.category || badgeLabel}</span>
              {dateLabel && <span className="content-date-tag">{dateLabel}</span>}
            </div>
            <strong className="product-name">
              <HighlightText text={item.name} query={highlightQuery} />
            </strong>
            {item.description && (
              <p className="search-result-desc content-article-desc">
                <HighlightText text={item.description} query={highlightQuery} />
              </p>
            )}
            {(item.author || item.brand) && (
              <div className="product-meta">
                {item.author && (
                  <span className="product-meta-item">
                    <strong>By</strong> {item.author}
                  </span>
                )}
                {!item.author && item.brand && (
                  <span className="product-meta-item">{item.brand}</span>
                )}
              </div>
            )}
          </div>
        </Link>
      </li>
    );
  }

  // 3. PRODUCT CARD (price, part #, model, SKU when the source has them)
  if (kind === 'product') {
    return (
      <li className={`product-card${item.ranking ? ` rank-card rank-card-${item.ranking.kind}` : ''}`}>
        <RankBadge ranking={item.ranking} />
        <Link href={href} className="product-card-link" {...linkProps}>
          <div className="product-thumb-wrap">
            {item.image ? (
              <img src={item.image} alt={item.name} loading="lazy" className="product-thumb" />
            ) : (
              <div className="product-thumb-placeholder">No Image</div>
            )}
          </div>
          <div className="product-card-body">
            <div className="product-badges">
              {item.brand && <span className="badge badge-brand">{item.brand}</span>}
              {item.category && <span className="badge badge-cat">{item.category}</span>}
            </div>
            <strong className="product-name">
              <HighlightText text={item.name} query={highlightQuery} />
            </strong>
            {item.price != null && Number.isFinite(item.price) && (
              <div className="product-price">
                ${item.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            )}
            {item.description && (
              <p className="search-result-desc">
                <HighlightText text={item.description} query={highlightQuery} />
              </p>
            )}
            {(item.partNumber || item.modelNumber || item.sku) && (
              <div className="product-meta">
                {item.partNumber && (
                  <span className="product-meta-item">
                    <strong>Part #:</strong> {item.partNumber}
                  </span>
                )}
                {item.modelNumber && item.modelNumber !== item.partNumber && (
                  <span className="product-meta-item">
                    <strong>Model:</strong> {item.modelNumber}
                  </span>
                )}
                {item.sku && item.sku !== item.partNumber && item.sku !== item.modelNumber && (
                  <span className="product-meta-item">
                    <strong>SKU:</strong> {item.sku}
                  </span>
                )}
              </div>
            )}
            {item.attachmentCount != null && item.attachmentCount > 0 && (
              <div className="product-docs-note">
                {item.attachmentCount} document{item.attachmentCount > 1 ? 's' : ''} attached
              </div>
            )}
          </div>
        </Link>
      </li>
    );
  }

  // 4. GENERIC PAGE / CONTENT CARD
  const dateLabel = formatDisplayDate(item.publishedAt || item.startDate);
  return (
    <li className={`product-card content-card-article${item.ranking ? ` rank-card rank-card-${item.ranking.kind}` : ''}`}>
        <RankBadge ranking={item.ranking} />
      <Link href={href} className="product-card-link" {...linkProps}>
        <div className="content-cover-wrap content-cover-article">
          {item.image ? (
            <img src={item.image} alt={item.name} loading="lazy" className="content-cover-img" />
          ) : (
            <div className="product-thumb-placeholder">No Image</div>
          )}
        </div>
        <div className="product-card-body">
          {(item.brand || item.category || dateLabel) && (
            <div className="product-badges">
              {item.brand && <span className="badge badge-brand">{item.brand}</span>}
              {item.category && <span className="badge badge-cat">{item.category}</span>}
              {dateLabel && <span className="content-date-tag">{dateLabel}</span>}
            </div>
          )}
          <strong className="product-name">
            <HighlightText text={item.name} query={highlightQuery} />
          </strong>
          {item.description && (
            <p className="search-result-desc content-article-desc">
              <HighlightText text={item.description} query={highlightQuery} />
            </p>
          )}
        </div>
      </Link>
    </li>
  );
}

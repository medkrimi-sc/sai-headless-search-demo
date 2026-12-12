import { SearchService, type SearchDocument } from '@sitecore-content-sdk/search';

export interface SitecoreSearchOverrides {
  contextId?: string;
  searchIndexId?: string;
  locale?: string;
  edgeUrl?: string;
  /** The prospect's public website, used to resolve relative result links and images. */
  websiteUrl?: string;
}

export interface SitecoreSearchConfigState {
  configured: boolean;
  contextId: string;
  searchIndexId: string;
  locale?: string;
  edgeUrl?: string;
  missingVars: string[];
}

export type ContentKind = 'product' | 'event' | 'article' | 'news' | 'page';

export interface NormalizedSearchResult {
  id: string;
  name: string;
  brand: string;
  category: string;
  image: string;
  url: string;
  partNumber: string;
  modelNumber: string;
  sku: string;
  description: string;
  price: number | null;
  contentType: ContentKind;
  schemaType: string;
  publishedAt: string;
  startDate: string;
  endDate: string;
  location: string;
  author: string;
  raw: SearchDocument;
}

export function getSitecoreSearchConfig(overrides?: SitecoreSearchOverrides): SitecoreSearchConfigState {
  const contextId = overrides?.contextId?.trim() || process.env.SITECORE_EDGE_CONTEXT_ID?.trim() || '';
  const searchIndexId = overrides?.searchIndexId?.trim() || process.env.SITECORE_SEARCH_INDEX_ID?.trim() || '';
  const locale = overrides?.locale?.trim() || process.env.SITECORE_SEARCH_LOCALE?.trim() || undefined;
  const edgeUrl = overrides?.edgeUrl?.trim() || process.env.SITECORE_EDGE_URL?.trim() || undefined;

  const missingVars: string[] = [];
  if (!contextId) missingVars.push('SITECORE_EDGE_CONTEXT_ID');
  if (!searchIndexId) missingVars.push('SITECORE_SEARCH_INDEX_ID');

  return {
    configured: missingVars.length === 0,
    contextId,
    searchIndexId,
    locale,
    edgeUrl,
    missingVars,
  };
}

const serviceCache = new Map<string, SearchService>();

export function getSearchService(
  overrides?: SitecoreSearchOverrides
): { service: SearchService; config: SitecoreSearchConfigState } | null {
  const config = getSitecoreSearchConfig(overrides);
  if (!config.configured) return null;

  const key = `${config.contextId}|${config.edgeUrl || ''}`;
  let service = serviceCache.get(key);
  if (!service) {
    service = new SearchService({
      contextId: config.contextId,
      ...(config.edgeUrl ? { edgeUrl: config.edgeUrl } : {}),
    });
    if (serviceCache.size > 20) {
      serviceCache.clear();
    }
    serviceCache.set(key, service);
  }

  return { service, config };
}

function getFieldValue(doc: Record<string, unknown>, key: string): unknown {
  if (key.includes('.')) {
    return key
      .split('.')
      .reduce<unknown>(
        (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
        doc
      );
  }
  if (key in doc) return doc[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(doc)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function pickString(doc: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = getFieldValue(doc, key);

    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    if (Array.isArray(val)) {
      const firstStr = val.find((v) => typeof v === 'string' && v.trim());
      if (typeof firstStr === 'string') return firstStr.trim();
    }
  }
  return '';
}

function pickNumber(doc: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const val = getFieldValue(doc, key);
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      const n = Number(val.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

/**
 * Link for a search result: always the page on the prospect's own site. Absolute URLs are kept as is;
 * relative ones resolve against the source's website URL. Many indexes store the page address as the
 * document id (with no url field), so an id that is a URL is used too.
 */
function normalizeUrl(rawUrl: string, slugOrId: string, websiteUrl?: string): string {
  for (const candidate of [rawUrl, /^https?:\/\//i.test(slugOrId) ? slugOrId : '']) {
    if (!candidate) continue;
    try {
      return new URL(candidate, websiteUrl || undefined).toString();
    } catch {
      // not resolvable without a base URL
    }
    if (candidate.startsWith('/')) return candidate;
  }
  return websiteUrl || '#';
}

function resolveContentKind(
  rawType: string,
  signals: {
    hasProductFields: boolean;
    hasEventFields: boolean;
    hasArticleFields: boolean;
    url: string;
  }
): ContentKind {
  const t = rawType.trim().toLowerCase();
  if (t) {
    if (/event|webinar|conference|workshop|summit|session/.test(t)) return 'event';
    if (/product|offer|merchandise|item/.test(t)) return 'product';
    if (/news|press/.test(t)) return 'news';
    if (/article|blog|post|insight|story|resource|guide/.test(t)) return 'article';
  }
  if (signals.hasEventFields) return 'event';
  if (signals.hasProductFields) return 'product';
  if (signals.hasArticleFields) return 'article';

  const u = signals.url.toLowerCase();
  if (/\/(events?|webinars?|conferences?|workshops?)\b/.test(u)) return 'event';
  if (/\/(products?|shop|catalog|store)\b/.test(u)) return 'product';
  if (/\/(news|press|newsroom)\b/.test(u)) return 'news';
  if (/\/(blog|articles?|posts?|insights?|stories|resources?)\b/.test(u)) return 'article';

  return 'page';
}

export function normalizeSearchDocument(doc: SearchDocument, websiteUrl?: string): NormalizedSearchResult {
  const record = doc as Record<string, unknown>;
  const id = pickString(record, ['id', 'partNumber', 'sku', 'slug', 'url']) || Math.random().toString(36).slice(2);
  const slug = pickString(record, ['slug', 'partNumber', 'sku', 'id']);
  const name = pickString(record, ['name', 'title', 'shortDescription', 'tradeItemDescription', 'og_title', 'sku', 'id']) || 'Untitled';
  const brand = pickString(record, ['brand.name', 'brand', 'brandName', 'Brand Name']);
  const category = pickString(record, ['topCategory', 'category', 'Category']);
  const imageRaw = pickString(record, ['imageUrl', 'image_url', 'image', 'thumbnail', 'og_image', 'og:image']);
  let image = imageRaw;
  if (imageRaw && websiteUrl && !/^(https?:|data:)/i.test(imageRaw)) {
    try {
      image = new URL(imageRaw, websiteUrl).toString();
    } catch {
      image = imageRaw;
    }
  }
  const rawUrl = pickString(record, ['url', 'og_url', 'og:url', 'link', 'uri', 'page_url', 'canonical_url', 'href']);
  const partNumber = pickString(record, ['partNumber', 'part_number', 'Part Number', 'mpn', 'sku']);
  const modelNumber = pickString(record, ['modelNumber', 'model_number', 'model', 'Model Number', 'Model', 'mpn']);
  const sku = pickString(record, ['sku', 'SKU', 'product_sku', 'gtin', 'upc']);
  const description = pickString(record, ['marketingDescription', 'description', 'tradeItemDescription', 'shortDescription', 'og_description']);
  const price = pickNumber(record, [
    'listPriceUsd',
    'newListPriceUsd',
    'offers.price',
    'price',
    'listPrice',
    'list_price',
    'List Price',
    'price_usd',
  ]);

  const schemaType = pickString(record, [
    'schemaType',
    'schema_type',
    '@type',
    'contentType',
    'content_type',
    'type',
    'og:type',
    'og_type',
  ]);
  const publishedAt = pickString(record, [
    'publishedAt',
    'datePublished',
    'published_at',
    'article:published_time',
    'publishDate',
    'date',
  ]);
  const startDate = pickString(record, ['startDate', 'start_date', 'eventDate', 'event_date']);
  const endDate = pickString(record, ['endDate', 'end_date']);
  const location = pickString(record, ['location', 'location.name', 'venue', 'eventLocation', 'address']);
  const author = pickString(record, ['author', 'author.name', 'authorName', 'byline']);

  const normalizedUrl = normalizeUrl(rawUrl, slug, websiteUrl);
  const contentType = resolveContentKind(schemaType, {
    hasProductFields: Boolean(price != null || partNumber || modelNumber || sku),
    hasEventFields: Boolean(startDate || endDate || location),
    hasArticleFields: Boolean(publishedAt || author),
    url: normalizedUrl,
  });

  return {
    id,
    name,
    brand,
    category,
    image,
    url: normalizedUrl,
    partNumber,
    modelNumber,
    sku,
    description,
    price,
    contentType,
    schemaType,
    publishedAt,
    startDate,
    endDate,
    location,
    author,
    raw: doc,
  };
}

/**
 * Prospect feed & sitemap engine.
 *
 * Given any public website, discovers content URLs (products, events, blog, news, or all pages)
 * using robots.txt + sitemap(s) (following sitemap indexes), with a listing-page crawl fallback.
 * The JSON feed route then enriches each URL with Open Graph and JSON-LD metadata.
 *
 * Server-only: uses outbound fetch. Keep SSRF guards (see parseProspectSite) intact.
 */
import { isProspectContentType, type ProspectContentType } from './prospect-types';

type ConcreteType = Exclude<ProspectContentType, 'all'>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonLd = Record<string, any>;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const DEFAULT_LIMIT = 50;
const MAX_HTML_CHARS = 500_000;
const MAX_XML_CHARS = 5_000_000;
const MAX_SITEMAP_FETCHES = 25;
const MAX_SITEMAP_CHILDREN = 20;
const ENRICH_CONCURRENCY = 6;

const TYPE_KEYWORDS: Record<ConcreteType, string[]> = {
  products: ['products', 'product', 'shop', 'catalog', 'store', 'items', 'item', 'sku', 'p'],
  events: ['events', 'event', 'webinars', 'webinar', 'conferences', 'conference', 'workshops', 'workshop', 'summit', 'calendar', 'sessions', 'session'],
  blog: ['blog', 'blogs', 'articles', 'article', 'posts', 'post', 'insights', 'insight', 'stories', 'story', 'resources', 'resource'],
  news: ['news', 'press', 'newsroom'],
};

function keywordPattern(words: string[]): RegExp {
  const alt = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(^|[/_-])(${alt})([/_.-]|$)`, 'i');
}

const TYPE_PATTERNS: Record<ConcreteType, RegExp> = {
  products: keywordPattern(TYPE_KEYWORDS.products),
  events: keywordPattern(TYPE_KEYWORDS.events),
  blog: keywordPattern(TYPE_KEYWORDS.blog),
  news: keywordPattern(TYPE_KEYWORDS.news),
};

const TYPE_SECTIONS: Record<ConcreteType, string> = {
  products: 'products',
  events: 'events',
  blog: 'blog',
  news: 'news',
};

const SECTION_ROOTS = new Set([
  '/products', '/product', '/shop', '/catalog', '/store',
  '/events', '/event', '/webinars', '/blog', '/articles',
  '/news', '/press', '/newsroom', '/insights', '/resources',
]);

const ASSET_RE = /\.(jpe?g|png|gif|svg|webp|avif|ico|pdf|css|js|mjs|json|xml|txt|zip|mp4|mp3|woff2?|ttf|eot)$/i;

const SCHEMA_PRIORITY = ['Product', 'Event', 'NewsArticle', 'BlogPosting', 'Article'];
const SCHEMA_TO_TYPE: Record<string, string> = {
  Product: 'products',
  Event: 'events',
  BlogPosting: 'blog',
  Article: 'blog',
  NewsArticle: 'news',
};

// ---------- Query parsing & SSRF guard ----------

export interface ProspectSite {
  origin: string;
  host: string;
}

export interface ProspectQuery {
  site: ProspectSite;
  type: ProspectContentType;
  pathFilter: string;
  limit: number;
}

export interface DiscoveredUrl {
  url: string;
  lastmod: string | null;
}

export type DiscoverySource = 'sitemap' | 'listing' | 'none';

export function parseProspectSite(raw: string): ProspectSite {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Missing url parameter');
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid website URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http/https URLs are supported');
  }
  const host = parsed.hostname.toLowerCase();
  if (isPrivateHost(host)) {
    throw new Error('Private or local addresses are not supported');
  }
  return { origin: parsed.origin, host: host.replace(/^www\./, '') };
}

function isPrivateHost(host: string): boolean {
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || host === '[::1]') return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  const m = host.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return false;
}

export function normalizePathFilter(raw: string | null): string {
  if (!raw) return '';
  let p = raw.trim().split(/[?#]/)[0];
  if (!p) return '';
  if (!p.startsWith('/')) p = `/${p}`;
  return p.replace(/\/{2,}/g, '/').slice(0, 200).toLowerCase();
}

export function parseProspectQuery(sp: URLSearchParams, maxLimit: number): ProspectQuery {
  const site = parseProspectSite(sp.get('url') ?? '');

  const typeRaw = (sp.get('type') ?? 'all').trim().toLowerCase();
  if (!isProspectContentType(typeRaw)) {
    throw new Error(`Unsupported type "${typeRaw}". Use one of: all, products, events, blog, news.`);
  }

  const limitRaw = parseInt(sp.get('limit') ?? '', 10);
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, maxLimit) : Math.min(DEFAULT_LIMIT, maxLimit);

  return { site, type: typeRaw, pathFilter: normalizePathFilter(sp.get('path')), limit };
}

// ---------- Fetch helpers ----------

async function fetchText(url: string, timeoutMs: number, maxChars: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (/^(image|video|audio|font)\//i.test(contentType)) return null;
    return (await res.text()).slice(0, maxChars);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function safeUrl(raw: string, base?: string): URL | null {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u;
  } catch {
    return null;
  }
}

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ---------- URL discovery ----------

function makeMatcher(query: ProspectQuery): (u: URL) => boolean {
  const pattern = query.type === 'all' ? null : TYPE_PATTERNS[query.type];
  const pathFilter = query.pathFilter;
  const filterRoot = pathFilter.replace(/\/+$/, '');

  return (u: URL) => {
    if (u.hostname.toLowerCase().replace(/^www\./, '') !== query.site.host) return false;
    const path = u.pathname.toLowerCase();
    const stripped = path.replace(/\/+$/, '');
    if (!stripped || ASSET_RE.test(path)) return false;
    if (SECTION_ROOTS.has(stripped) || (filterRoot && stripped === filterRoot)) return false;
    if (pathFilter && !path.includes(pathFilter)) return false;
    if (pattern && !pattern.test(path)) return false;
    return true;
  };
}

function parseSitemap(xml: string): { isIndex: boolean; entries: Array<{ loc: string; lastmod: string | null }> } {
  const isIndex = /<sitemapindex\b/i.test(xml);
  const blockRe = isIndex ? /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi : /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  const entries: Array<{ loc: string; lastmod: string | null }> = [];
  for (const m of xml.matchAll(blockRe)) {
    const block = m[1];
    const loc = block.match(/<loc>\s*([\s\S]*?)\s*<\/loc>/i)?.[1];
    if (!loc) continue;
    const lastmod = block.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/i)?.[1];
    entries.push({ loc: decodeHtml(loc).trim(), lastmod: lastmod ? decodeHtml(lastmod).trim() : null });
  }
  return { isIndex, entries };
}

async function sitemapCandidates(origin: string): Promise<string[]> {
  const robots = await fetchText(`${origin}/robots.txt`, 4000, 200_000);
  const declared = robots ? Array.from(robots.matchAll(/^\s*sitemap:\s*(\S+)/gim), (m) => m[1]) : [];
  return Array.from(new Set([...declared, `${origin}/sitemap.xml`]));
}

async function collectFromSitemaps(
  query: ProspectQuery,
  matches: (u: URL) => boolean,
  deadline: number
): Promise<DiscoveredUrl[]> {
  const queue = await sitemapCandidates(query.site.origin);
  const seen = new Set<string>();
  const found = new Map<string, DiscoveredUrl>();
  let fetches = 0;

  while (queue.length > 0 && fetches < MAX_SITEMAP_FETCHES && Date.now() < deadline) {
    const smUrl = queue.shift() as string;
    if (seen.has(smUrl)) continue;
    seen.add(smUrl);
    fetches++;

    const xml = await fetchText(smUrl, 8000, MAX_XML_CHARS);
    if (!xml) continue;

    const { isIndex, entries } = parseSitemap(xml);
    if (isIndex) {
      for (const e of entries.slice(0, MAX_SITEMAP_CHILDREN)) {
        if (!/\.gz$/i.test(e.loc)) queue.push(e.loc);
      }
      continue;
    }

    for (const e of entries) {
      const u = safeUrl(e.loc);
      if (!u || !matches(u)) continue;
      const key = `${u.origin}${u.pathname}${u.search}`;
      if (!found.has(key)) found.set(key, { url: key, lastmod: e.lastmod });
      if (found.size >= query.limit) return Array.from(found.values());
    }
  }
  return Array.from(found.values());
}

async function collectFromListing(
  query: ProspectQuery,
  matches: (u: URL) => boolean,
  deadline: number
): Promise<DiscoveredUrl[]> {
  const origin = query.site.origin;
  const pages: string[] = [`${origin}/`];
  if (query.pathFilter) pages.push(`${origin}${query.pathFilter.replace(/\/+$/, '')}/`);
  if (query.type !== 'all') pages.push(`${origin}/${TYPE_SECTIONS[query.type]}/`);

  const found = new Map<string, DiscoveredUrl>();
  for (const page of Array.from(new Set(pages))) {
    if (Date.now() >= deadline || found.size >= query.limit) break;
    const html = await fetchText(page, 8000, MAX_HTML_CHARS);
    if (!html) continue;

    for (const m of html.matchAll(/<a\b[^>]*?\bhref=["']([^"'#]+)["']/gi)) {
      const u = safeUrl(decodeHtml(m[1]), page);
      if (!u || !matches(u)) continue;
      const key = `${u.origin}${u.pathname}${u.search}`;
      if (!found.has(key)) found.set(key, { url: key, lastmod: null });
      if (found.size >= query.limit) break;
    }
  }
  return Array.from(found.values());
}

export async function discoverProspectUrls(
  query: ProspectQuery,
  deadline: number
): Promise<{ urls: DiscoveredUrl[]; source: DiscoverySource }> {
  const matches = makeMatcher(query);

  const fromSitemaps = await collectFromSitemaps(query, matches, deadline);
  if (fromSitemaps.length > 0) return { urls: fromSitemaps, source: 'sitemap' };

  const fromListing = await collectFromListing(query, matches, deadline);
  if (fromListing.length > 0) return { urls: fromListing, source: 'listing' };

  return { urls: [], source: 'none' };
}

export function renderSitemapXml(urls: DiscoveredUrl[]): string {
  const body = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.url)}</loc>${
          u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
        }\n  </url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generated prospect sitemap: ${urls.length} URLs -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

// ---------- Metadata enrichment ----------

export interface ProspectItem {
  id: string;
  url: string;
  type: string;
  schemaType: string | null;
  title: string;
  description: string;
  image: string | null;
  publishedAt: string | null;
  modifiedAt: string | null;
  author: string | null;
  brand: string | null;
  sku: string | null;
  price: number | null;
  currency: string | null;
  availability: string | null;
  startDate: string | null;
  endDate: string | null;
  location: string | null;
}

function metaMap(html: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = tag.match(/\b(?:property|name)=["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const content = tag.match(/\bcontent=["']([^"']*)["']/i)?.[1];
    if (key && content && !map.has(key)) map.set(key, decodeHtml(content).trim());
  }
  return map;
}

function pageTitle(html: string): string {
  const t = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  return t ? decodeHtml(t).trim() : '';
}

function slugTitle(url: string): string {
  try {
    const seg = decodeURIComponent(new URL(url).pathname).split('/').filter(Boolean).pop() || '';
    const title = seg
      .replace(/\.(html?|php|aspx?)$/i, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
    return title || url;
  } catch {
    return url;
  }
}

function jsonLdNodes(html: string): JsonLd[] {
  const nodes: JsonLd[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const node = queue.shift();
        if (!node || typeof node !== 'object') continue;
        const obj = node as JsonLd;
        if (Array.isArray(obj['@graph'])) queue.push(...obj['@graph']);
        nodes.push(obj);
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }
  return nodes;
}

function schemaTypeOf(node: JsonLd): string | null {
  const t = node['@type'];
  const list: unknown[] = Array.isArray(t) ? t : [t];
  const hit = list.find((x) => typeof x === 'string' && SCHEMA_PRIORITY.includes(x));
  return typeof hit === 'string' ? hit : null;
}

function pickPrimary(nodes: JsonLd[]): { node: JsonLd; schemaType: string } | null {
  for (const want of SCHEMA_PRIORITY) {
    const node = nodes.find((n) => schemaTypeOf(n) === want);
    if (node) return { node, schemaType: want };
  }
  return null;
}

function pickText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return decodeHtml(v).trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) {
    for (const x of v) {
      const t = pickText(x);
      if (t) return t;
    }
    return '';
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return pickText(o.name ?? o.url ?? o.contentUrl ?? o.text ?? o['@value']);
  }
  return '';
}

function locationText(v: unknown): string {
  if (!v) return '';
  if (typeof v === 'string') return decodeHtml(v).trim();
  if (Array.isArray(v)) return locationText(v[0]);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const name = pickText(o.name);
    const addr = o.address;
    let addrText = '';
    if (typeof addr === 'string') {
      addrText = addr;
    } else if (addr && typeof addr === 'object') {
      const a = addr as Record<string, unknown>;
      addrText = ['streetAddress', 'addressLocality', 'addressRegion', 'addressCountry']
        .map((k) => pickText(a[k]))
        .filter(Boolean)
        .join(', ');
    }
    return [name, addrText].filter(Boolean).join(' — ');
  }
  return '';
}

function isNumeric(v: unknown): boolean {
  return v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));
}

function resolveType(url: string, schemaType: string | null, query: ProspectQuery): string {
  if (query.type !== 'all') return query.type;
  const path = safeUrl(url)?.pathname.toLowerCase() ?? '';
  for (const t of ['products', 'events', 'blog', 'news'] as const) {
    if (TYPE_PATTERNS[t].test(path)) return t;
  }
  return (schemaType && SCHEMA_TO_TYPE[schemaType]) || 'page';
}

function fallbackItem(d: DiscoveredUrl, query: ProspectQuery): ProspectItem {
  return {
    id: d.url,
    url: d.url,
    type: resolveType(d.url, null, query),
    schemaType: null,
    title: slugTitle(d.url),
    description: '',
    image: null,
    publishedAt: null,
    modifiedAt: d.lastmod,
    author: null,
    brand: null,
    sku: null,
    price: null,
    currency: null,
    availability: null,
    startDate: null,
    endDate: null,
    location: null,
  };
}

function parseItem(html: string, d: DiscoveredUrl, query: ProspectQuery): ProspectItem {
  const meta = metaMap(html);
  const primary = pickPrimary(jsonLdNodes(html));
  const node: JsonLd = primary?.node ?? {};
  const schemaType = primary?.schemaType ?? null;
  const offer: JsonLd | undefined = Array.isArray(node.offers) ? node.offers[0] : node.offers;
  const priceRaw = offer?.price ?? offer?.lowPrice;
  const imageRaw = pickText(node.image) || meta.get('og:image') || '';

  return {
    id: d.url,
    url: d.url,
    type: resolveType(d.url, schemaType, query),
    schemaType,
    title: pickText(node.name) || meta.get('og:title') || pageTitle(html) || slugTitle(d.url),
    description: pickText(node.description) || meta.get('description') || meta.get('og:description') || '',
    image: imageRaw ? safeUrl(imageRaw, d.url)?.toString() ?? null : null,
    publishedAt: pickText(node.datePublished) || meta.get('article:published_time') || null,
    modifiedAt: pickText(node.dateModified) || meta.get('article:modified_time') || d.lastmod,
    author: pickText(node.author) || meta.get('author') || null,
    brand: pickText(node.brand) || null,
    sku: pickText(node.sku) || pickText(node.mpn) || null,
    price: isNumeric(priceRaw) ? Number(priceRaw) : null,
    currency: pickText(offer?.priceCurrency) || null,
    availability: pickText(offer?.availability).replace(/^https?:\/\/schema\.org\//i, '') || null,
    startDate: pickText(node.startDate) || null,
    endDate: pickText(node.endDate) || null,
    location: locationText(node.location) || null,
  };
}

async function enrichUrl(d: DiscoveredUrl, query: ProspectQuery): Promise<ProspectItem> {
  const html = await fetchText(d.url, 6000, MAX_HTML_CHARS);
  if (!html) return fallbackItem(d, query);
  return parseItem(html, d, query);
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function buildProspectFeed(
  query: ProspectQuery,
  deadline: number
): Promise<{ items: ProspectItem[]; discovery: DiscoverySource; discoveredCount: number }> {
  const { urls, source } = await discoverProspectUrls(query, deadline);
  const slice = urls.slice(0, query.limit);
  const items = await mapWithConcurrency(slice, ENRICH_CONCURRENCY, (d) =>
    Date.now() < deadline ? enrichUrl(d, query) : Promise.resolve(fallbackItem(d, query))
  );
  return { items, discovery: source, discoveredCount: urls.length };
}

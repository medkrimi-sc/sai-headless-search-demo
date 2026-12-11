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

  // A path in the website URL itself (e.g. https://www.ikea.com/us/en/) scopes discovery when no
  // explicit path filter is given.
  let sitePath = '';
  try {
    const raw = (sp.get('url') ?? '').trim();
    sitePath = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).pathname;
  } catch {
    sitePath = '';
  }
  const pathFilter = normalizePathFilter(sp.get('path')) || normalizePathFilter(sitePath === '/' ? '' : sitePath);

  return { site, type: typeRaw, pathFilter, limit };
}

// ---------- Fetch helpers ----------

async function fetchText(url: string, timeoutMs: number, maxChars: number): Promise<string | null> {
  return (await fetchPage(url, timeoutMs, maxChars))?.html ?? null;
}

/** Fetches an HTML page and reports the final URL after redirects (used to resolve relative links). */
async function fetchPage(
  url: string,
  timeoutMs: number,
  maxChars: number
): Promise<{ html: string; finalUrl: string } | null> {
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
    return { html: (await res.text()).slice(0, maxChars), finalUrl: res.url || url };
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
    const unlocalized = stripped.replace(/^\/[a-z]{2}([-_][a-z]{2,4})?(?=\/|$)/i, '');
    if (!unlocalized) return false; // a language home page such as /it-IT/
    if (SECTION_ROOTS.has(stripped) || SECTION_ROOTS.has(unlocalized) || (filterRoot && stripped === filterRoot)) {
      return false;
    }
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

    const matching: Array<{ key: string; lastmod: string | null }> = [];
    for (const e of entries) {
      const u = safeUrl(e.loc);
      if (!u || !matches(u)) continue;
      matching.push({ key: `${u.origin}${u.pathname}${u.search}`, lastmod: e.lastmod });
    }
    // For "All pages", sample the whole file evenly: sitemaps are usually grouped by section, so the
    // first N entries would all be one kind of page.
    const stride = query.type === 'all' ? Math.max(1, Math.ceil(matching.length / candidateCap(query))) : 1;
    for (let i = 0; i < matching.length; i += stride) {
      const { key, lastmod } = matching[i];
      if (!found.has(key)) found.set(key, { url: key, lastmod });
      if (found.size >= candidateCap(query)) return Array.from(found.values());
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
    if (Date.now() >= deadline || found.size >= candidateCap(query)) break;
    const html = await fetchText(page, 8000, MAX_HTML_CHARS);
    if (!html) continue;

    for (const m of html.matchAll(/<a\b[^>]*?\bhref=["']([^"'#]+)["']/gi)) {
      const u = safeUrl(decodeHtml(m[1]), page);
      if (!u || !matches(u)) continue;
      const key = `${u.origin}${u.pathname}${u.search}`;
      if (!found.has(key)) found.set(key, { url: key, lastmod: null });
      if (found.size >= candidateCap(query)) break;
    }
  }
  return Array.from(found.values());
}

// ---------- Content mix ----------

const LOCALE_SEGMENT = /^[a-z]{2}([-_][a-z]{2,4})?$/i;

/** For "All pages", read a much larger pool of candidate URLs so the final pick can mix content types. */
function candidateCap(query: ProspectQuery): number {
  return query.type === 'all' ? Math.min(Math.max(query.limit * 8, 400), 4000) : query.limit;
}

function pathSegments(url: string): string[] {
  const segs = (safeUrl(url)?.pathname.toLowerCase() ?? '').split('/').filter(Boolean);
  return segs.length > 0 && LOCALE_SEGMENT.test(segs[0]) ? segs.slice(1) : segs;
}

/** Best guess of a URL's content type from its path alone (before the page is fetched). */
function guessTypeFromPath(url: string): ConcreteType | 'page' {
  const path = `/${pathSegments(url).join('/')}`;
  for (const t of ['products', 'events', 'news', 'blog'] as const) {
    if (TYPE_PATTERNS[t].test(path)) return t;
  }
  return 'page';
}

function roundRobin<T>(groups: T[][], limit: number): T[] {
  const out: T[] = [];
  const queues = groups.map((g) => [...g]);
  while (out.length < limit && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next !== undefined) out.push(next);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/**
 * Picks a balanced mix for "All pages": the same page in several languages counts once, then URLs are
 * taken in turn from each content type (articles, products, pages, events, news) and, within a type,
 * from each site section, so one large section cannot crowd out the rest.
 */
function balanceMix(urls: DiscoveredUrl[], limit: number): DiscoveredUrl[] {
  const hasLocale = (url: string) => LOCALE_SEGMENT.test((safeUrl(url)?.pathname ?? '').split('/').filter(Boolean)[0] ?? '');
  const byPath = new Map<string, DiscoveredUrl>();
  for (const d of urls) {
    const key = pathSegments(d.url).join('/');
    const existing = byPath.get(key);
    if (!existing || (hasLocale(existing.url) && !hasLocale(d.url))) byPath.set(key, d);
  }
  const deduped = Array.from(byPath.values());
  // Stick to the default language when the site has enough pages in it
  const defaultLanguage = deduped.filter((d) => !hasLocale(d.url));
  const unique = defaultLanguage.length >= limit ? defaultLanguage : deduped;

  const byType = new Map<string, Map<string, DiscoveredUrl[]>>();
  for (const d of unique) {
    const type = guessTypeFromPath(d.url);
    const section = pathSegments(d.url)[0] ?? '';
    if (!byType.has(type)) byType.set(type, new Map());
    const sections = byType.get(type) as Map<string, DiscoveredUrl[]>;
    if (!sections.has(section)) sections.set(section, []);
    (sections.get(section) as DiscoveredUrl[]).push(d);
  }

  const order = ['blog', 'products', 'page', 'events', 'news'];
  const typeLists = order
    .filter((t) => byType.has(t))
    .map((t) => {
      const sections = Array.from((byType.get(t) as Map<string, DiscoveredUrl[]>).values());
      return roundRobin(sections, Number.MAX_SAFE_INTEGER);
    });
  return roundRobin(typeLists, limit);
}

function pickForQuery(urls: DiscoveredUrl[], query: ProspectQuery): DiscoveredUrl[] {
  return query.type === 'all' ? balanceMix(urls, query.limit) : urls.slice(0, query.limit);
}

export async function discoverProspectUrls(
  query: ProspectQuery,
  deadline: number
): Promise<{ urls: DiscoveredUrl[]; source: DiscoverySource }> {
  const matches = makeMatcher(query);

  const fromSitemaps = await collectFromSitemaps(query, matches, deadline);
  if (fromSitemaps.length > 0) return { urls: pickForQuery(fromSitemaps, query), source: 'sitemap' };

  const fromListing = await collectFromListing(query, matches, deadline);
  if (fromListing.length > 0) return { urls: pickForQuery(fromListing, query), source: 'listing' };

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
  /** Human label for the type: Article, Product, Page, Event or News. */
  contentType: string;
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
  /** Internal: other title options, used to replace generic site-wide titles. Not sent in the feed. */
  titleCandidates?: string[];
  /** Internal: image options in priority order, checked for public access before the feed is sent. */
  imageCandidates?: string[];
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
  // Prefer the document <title> in <head>; <title> elements inside inline SVGs are icon labels.
  const head = html.match(/<head\b[\s\S]*?<\/head>/i)?.[0] || html;
  for (const m of head.matchAll(/<title[^>]*>([^<]*)<\/title>/gi)) {
    const t = decodeHtml(m[1]).trim();
    if (t) return t;
  }
  return '';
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

const OG_TYPE_TO_TYPE: Record<string, string> = {
  article: 'blog',
  'blog': 'blog',
  product: 'products',
  'product.item': 'products',
  'og:product': 'products',
  event: 'events',
};

const CONTENT_TYPE_LABELS: Record<string, string> = {
  products: 'Product',
  events: 'Event',
  blog: 'Article',
  news: 'News',
  page: 'Page',
};

/** Content type from the page's own declarations: JSON-LD first, then og:type, then the URL path. */
function resolveType(url: string, schemaType: string | null, query: ProspectQuery, ogType = ''): string {
  if (query.type !== 'all') return query.type;
  if (schemaType && SCHEMA_TO_TYPE[schemaType]) return SCHEMA_TO_TYPE[schemaType];
  const og = OG_TYPE_TO_TYPE[ogType.trim().toLowerCase()];
  if (og) return og;
  return guessTypeFromPath(url);
}

// ---------- Title / description / image extraction ----------

const IMG_SKIP_PATTERN =
  /(logo|icon|sprite|favicon|avatar|badge|pixel|spacer|blank|placeholder|loader|spinner|tracking|1x1|transparent)/i;

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return decodeHtml((m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim());
}

/** Picks the largest candidate from a srcset attribute. */
function bestFromSrcset(srcset: string): string {
  let best = '';
  let bestScore = -1;
  for (const part of srcset.split(/,\s+(?=\S)/)) {
    const [u, d] = part.trim().split(/\s+/);
    if (!u) continue;
    const score = d ? parseFloat(d) || 0 : 1;
    if (score > bestScore) {
      best = u;
      bestScore = score;
    }
  }
  return best;
}

/** Returns the main content region of a page: <main>, <article> or [role=main], else <body> minus header/nav/footer. */
function contentBlock(html: string): string {
  const region =
    html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ||
    html.match(/<[a-z]+\b[^>]*\brole=["']main["'][\s\S]*$/i)?.[0] ||
    html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] ||
    html.match(/<body\b[\s\S]*<\/body>/i)?.[0] ||
    html;
  return region
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(header|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ');
}

/** First meaningful image inside the content block (skips logos, icons, tracking pixels, data URIs and tiny images). */
function firstContentImage(content: string): string {
  for (const m of content.matchAll(/<(img|source)\b[^>]*>/gi)) {
    const tag = m[0];
    const candidates = [
      attr(tag, 'data-src'),
      attr(tag, 'data-lazy-src'),
      attr(tag, 'data-original'),
      bestFromSrcset(attr(tag, 'data-srcset')),
      bestFromSrcset(attr(tag, 'srcset')),
      attr(tag, 'src'),
    ].filter(Boolean);
    const src = candidates.find((c) => !/^data:/i.test(c));
    if (!src) continue;
    if (/\.svg(\?|$)/i.test(src) || IMG_SKIP_PATTERN.test(src)) continue;
    const width = parseInt(attr(tag, 'width'), 10);
    const height = parseInt(attr(tag, 'height'), 10);
    if ((width && width < 80) || (height && height < 80)) continue;
    return src;
  }
  // Inline background images, e.g. hero banners
  const bg = content.match(/background(?:-image)?\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/i)?.[1];
  if (bg && !/^data:/i.test(bg) && !IMG_SKIP_PATTERN.test(bg)) return decodeHtml(bg);
  return '';
}

function stripTags(s: string): string {
  return decodeHtml(
    s
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&#160;/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s: string, max = 300): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).trim()}…`;
}

/** First paragraph of real prose in the content block. */
function firstParagraph(content: string): string {
  for (const m of content.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = stripTags(m[1]);
    if (text.length >= 40) return truncate(text);
  }
  return '';
}

function firstHeading(content: string): string {
  const h = content.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  return h ? stripTags(h) : '';
}

/** Base URL for resolving relative links: <base href> if present, else the page's final URL. */
function baseUrlOf(html: string, pageUrl: string): string {
  const href = html.match(/<base\b[^>]*\bhref=["']([^"']+)["']/i)?.[1];
  return (href && safeUrl(decodeHtml(href), pageUrl)?.toString()) || pageUrl;
}

/** Resolves an image reference to an absolute http(s) URL (handles relative, root-relative and protocol-relative paths). */
function absoluteImage(raw: string, base: string): string {
  const u = raw ? safeUrl(raw.trim(), base) : null;
  return u ? u.toString() : '';
}

interface SiteDefaults {
  title: string;
  description: string;
  image: string;
}

const imageChecks = new Map<string, Promise<boolean>>();

/**
 * True when the URL serves an image publicly. Catches og:images that point at a private host (for
 * example a CMS authoring server that redirects to a login page). Results are cached.
 */
function isPublicImage(url: string): Promise<boolean> {
  const cached = imageChecks.get(url);
  if (cached) return cached;
  const check = (async () => {
    for (const method of ['HEAD', 'GET'] as const) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(url, {
          method,
          signal: controller.signal,
          redirect: 'follow',
          cache: 'no-store',
          headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.5', ...(method === 'GET' ? { Range: 'bytes=0-1023' } : {}) },
        });
        void res.body?.cancel();
        const type = res.headers.get('content-type') || '';
        if (res.ok && /^image\//i.test(type)) return true;
        if (res.ok && /text\/html/i.test(type)) return false; // a login or error page
        if (method === 'HEAD' && (res.status === 405 || res.status === 403 || !type)) continue;
        if (res.ok && !type) return true;
        return false;
      } catch {
        if (method === 'GET') return false;
      } finally {
        clearTimeout(timer);
      }
    }
    return false;
  })();
  imageChecks.set(url, check);
  if (imageChecks.size > 5000) imageChecks.clear();
  return check;
}

/** The first candidate image that actually loads. */
async function firstPublicImage(candidates: string[]): Promise<string> {
  const unique = Array.from(new Set(candidates.filter(Boolean))).slice(0, 5);
  for (const url of unique) {
    if (await isPublicImage(url)) return url;
  }
  return '';
}

/** Site-wide fallbacks, read once from the home page, so every item gets a description and image. */
async function loadSiteDefaults(origin: string): Promise<SiteDefaults> {
  const page = await fetchPage(origin + '/', 6000, MAX_HTML_CHARS);
  if (!page) return { title: new URL(origin).hostname, description: '', image: '' };
  const { html, finalUrl } = page;
  const meta = metaMap(html);
  const base = baseUrlOf(html, finalUrl);
  const content = contentBlock(html);
  const iconHref = html.match(/<link\b[^>]*\brel=["'][^"']*apple-touch-icon[^"']*["'][^>]*>/i)?.[0];
  const image = await firstPublicImage([
    absoluteImage(meta.get('og:image') || meta.get('og:image:url') || '', base),
    absoluteImage(meta.get('twitter:image') || '', base),
    absoluteImage(firstContentImage(content), base),
    absoluteImage(iconHref ? attr(iconHref, 'href') : '', base),
  ]);
  return {
    title: meta.get('og:site_name') || meta.get('og:title') || pageTitle(html) || new URL(origin).hostname,
    description:
      meta.get('description') || meta.get('og:description') || meta.get('twitter:description') || firstParagraph(content),
    image,
  };
}

function fallbackItem(d: DiscoveredUrl, query: ProspectQuery, site: SiteDefaults): ProspectItem {
  const title = slugTitle(d.url);
  const type = resolveType(d.url, null, query);
  return {
    id: d.url,
    url: d.url,
    type,
    contentType: CONTENT_TYPE_LABELS[type] || 'Page',
    schemaType: null,
    title,
    description: site.description || `${title} — ${site.title}`,
    image: site.image || null,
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

function parseItem(html: string, pageUrl: string, d: DiscoveredUrl, query: ProspectQuery, site: SiteDefaults): ProspectItem {
  const meta = metaMap(html);
  const primary = pickPrimary(jsonLdNodes(html));
  const node: JsonLd = primary?.node ?? {};
  const schemaType = primary?.schemaType ?? null;
  const offer: JsonLd | undefined = Array.isArray(node.offers) ? node.offers[0] : node.offers;
  const priceRaw = offer?.price ?? offer?.lowPrice;
  const base = baseUrlOf(html, pageUrl);
  const content = contentBlock(html);

  const titleCandidates = Array.from(
    new Set(
      [
        meta.get('og:title'),
        pickText(node.name),
        meta.get('twitter:title'),
        pageTitle(html),
        firstHeading(content),
        slugTitle(d.url),
      ]
        .map((t) => (t || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
    )
  );
  const title = titleCandidates[0];

  const description = truncate(
    meta.get('og:description') ||
      stripTags(pickText(node.description)) ||
      meta.get('description') ||
      meta.get('twitter:description') ||
      firstParagraph(content) ||
      site.description ||
      `${title} — ${site.title}`
  );

  // Declared images first (og:image, then JSON-LD, then twitter:image), then the first image in the
  // content block, then the site's default image.
  const imageCandidates = [
    absoluteImage(meta.get('og:image') || meta.get('og:image:url') || meta.get('og:image:secure_url') || '', base),
    absoluteImage(pickText(node.image), base),
    absoluteImage(meta.get('twitter:image') || meta.get('twitter:image:src') || '', base),
    absoluteImage(firstContentImage(content), base),
  ].filter(Boolean);
  const image = imageCandidates[0] || site.image;

  const type = resolveType(d.url, schemaType, query, meta.get('og:type') || '');
  return {
    id: d.url,
    url: d.url,
    type,
    contentType: CONTENT_TYPE_LABELS[type] || 'Page',
    schemaType,
    title,
    description,
    image: image || null,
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
    titleCandidates,
    imageCandidates,
  };
}

/**
 * Some sites reuse one og:title on every page (e.g. "Brand | Resources"). When several items share
 * a title, each falls back to its next distinct candidate (JSON-LD name, <title>, <h1>, URL slug).
 */
function dedupeGenericTitles(items: ProspectItem[]): ProspectItem[] {
  // How many items offer each title anywhere in their candidates
  const counts = new Map<string, number>();
  for (const i of items) {
    for (const t of new Set(i.titleCandidates?.length ? i.titleCandidates : [i.title])) {
      counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  return items.map((item) => {
    const { titleCandidates = [], ...rest } = item;
    if ((counts.get(item.title) || 0) < 2) return rest;
    const better = titleCandidates.find((t) => (counts.get(t) || 0) < 2);
    return better ? { ...rest, title: better } : rest;
  });
}

async function enrichUrl(d: DiscoveredUrl, query: ProspectQuery, site: SiteDefaults): Promise<ProspectItem> {
  const page = await fetchPage(d.url, 6000, MAX_HTML_CHARS);
  if (!page) return fallbackItem(d, query, site);
  const { imageCandidates = [], ...item } = parseItem(page.html, page.finalUrl, d, query, site);
  // Declared images first (og:image, JSON-LD, twitter:image), then the first content image; skip any
  // that do not load publicly.
  const image = (await firstPublicImage(imageCandidates)) || site.image;
  return { ...item, image: image || null };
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
  const [{ urls, source }, site] = await Promise.all([
    discoverProspectUrls(query, deadline),
    loadSiteDefaults(query.site.origin),
  ]);
  const slice = urls.slice(0, query.limit);
  const items = await mapWithConcurrency(slice, ENRICH_CONCURRENCY, (d) =>
    Date.now() < deadline ? enrichUrl(d, query, site) : Promise.resolve(fallbackItem(d, query, site))
  );
  return { items: dedupeGenericTitles(items), discovery: source, discoveredCount: urls.length };
}

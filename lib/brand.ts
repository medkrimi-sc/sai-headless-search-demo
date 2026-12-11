/**
 * Brand extraction for the "Grab brand" button: finds a website's full logo
 * (not its favicon or logomark) and its primary brand color.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
export const DEFAULT_BRAND_COLOR = '#0057b8';

// ---------- Small helpers ----------

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&reg;/g, '®')
    .replace(/&trade;/g, '™')
    .replace(/&copy;/g, '©')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return decodeHtml((m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim());
}

export function resolveUrl(href: string | undefined, base: string): string {
  if (!href) return '';
  try {
    const u = new URL(href.trim(), base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function metaContent(html: string, key: string): string {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const k = (attr(tag, 'name') || attr(tag, 'property')).toLowerCase();
    if (k === key.toLowerCase()) return attr(tag, 'content');
  }
  return '';
}

async function fetchWithTimeout(url: string, timeoutMs: number, accept: string): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
      headers: { 'User-Agent': USER_AGENT, Accept: accept },
    });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Colors ----------

type RGB = [number, number, number];

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => clamp255(v).toString(16).padStart(2, '0')).join('')}`;
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function oklchToRgb(L: number, C: number, H: number): RGB {
  const hr = (H * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  const gamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.max(x, 0), 1 / 2.4) - 0.055);
  return [gamma(lin[0]) * 255, gamma(lin[1]) * 255, gamma(lin[2]) * 255];
}

function num(token: string, scale = 1): number {
  const t = token.trim();
  if (t.endsWith('%')) return (parseFloat(t) / 100) * scale;
  return parseFloat(t);
}

/** Parses a CSS color (hex, rgb/rgba, hsl/hsla, oklch, bare "r g b" or "h s% l%" channels) into a hex string. */
export function parseCssColor(raw: string | undefined): string {
  if (!raw) return '';
  const v = raw.trim().toLowerCase().replace(/\s*!important$/, '');
  const hex = v.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    if (h.length === 6 || h.length === 8) return `#${h.slice(0, 6)}`;
    return '';
  }
  const fn = v.match(/^(rgba?|hsla?|oklch)\(([^)]*)\)$/);
  const parts = (fn ? fn[2] : v).split(/[\s,/]+/).filter(Boolean);
  const kind = fn?.[1] ?? '';
  try {
    if (kind.startsWith('rgb') || (!kind && parts.length === 3 && parts.every((p) => /^\d+(\.\d+)?$/.test(p)))) {
      if (parts.length < 3) return '';
      return toHex([num(parts[0], 255), num(parts[1], 255), num(parts[2], 255)]);
    }
    if (kind.startsWith('hsl') || (!kind && parts.length === 3 && /%$/.test(parts[1]) && /%$/.test(parts[2]))) {
      if (parts.length < 3) return '';
      return toHex(hslToRgb(parseFloat(parts[0]), num(parts[1], 1), num(parts[2], 1)));
    }
    if (kind === 'oklch' && parts.length >= 3) {
      const L = parts[0].endsWith('%') ? parseFloat(parts[0]) / 100 : parseFloat(parts[0]);
      return toHex(oklchToRgb(L, parseFloat(parts[1]), parseFloat(parts[2]) || 0));
    }
  } catch {
    return '';
  }
  return '';
}

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Saturation and lightness (0..1) of a hex color. */
function satLight(hex: string): { s: number; l: number } {
  const [r, g, b] = hexToRgb(hex).map((x) => x / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { s, l };
}

/** A color that reads as a brand color: not white, not grey. */
function isChromatic(hex: string): boolean {
  if (!hex) return false;
  const { s, l } = satLight(hex);
  return s >= 0.25 && l > 0.08 && l < 0.93;
}

/** Usable at all as a brand color: anything that is not (near) white. */
function isUsable(hex: string): boolean {
  if (!hex) return false;
  return satLight(hex).l < 0.93;
}

// ---------- CSS variables ----------

const BRAND_VAR_NAMES = [
  'brand-primary',
  'color-brand-primary',
  'primary-color',
  'color-primary',
  'brand-color',
  'color-brand',
  'brand',
  'primary',
  'theme-primary',
  'theme-color',
  'accent-color',
  'color-accent',
  'accent',
];

/** Removes an at-rule block (with balanced braces) whose prelude matches the pattern, e.g. dark-mode media queries. */
function stripAtRules(css: string, prelude: RegExp): string {
  let out = '';
  let i = 0;
  const re = new RegExp(prelude.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const open = css.indexOf('{', m.index);
    if (open < 0) break;
    let depth = 0;
    let j = open;
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) break;
    }
    out += css.slice(i, m.index);
    i = j + 1;
    re.lastIndex = i;
  }
  return out + css.slice(i);
}

/**
 * Custom properties declared on the page, where a later declaration wins (as in the cascade),
 * so a site's theme overrides a framework's defaults. Dark-mode rules are ignored.
 */
function collectCssVars(css: string): Map<string, string> {
  const light = stripAtRules(css, /@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*/);
  const vars = new Map<string, string>();
  for (const rule of light.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
    if (/dark/i.test(rule[1])) continue;
    for (const m of rule[2].matchAll(/(--[a-z0-9_-]+)\s*:\s*([^;}]+)/gi)) {
      vars.set(m[1].toLowerCase(), m[2].trim());
    }
  }
  return vars;
}

function resolveVar(value: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 8) return '';
  const ref = value.match(/^var\(\s*(--[a-z0-9_-]+)\s*(?:,\s*([^)]+))?\)$/i);
  if (ref) {
    const next = vars.get(ref[1].toLowerCase());
    if (next) return resolveVar(next, vars, depth + 1);
    return ref[2] ? resolveVar(ref[2], vars, depth + 1) : '';
  }
  return parseCssColor(value);
}

/** The color assigned to a well-known primary/brand CSS custom property, following var() chains. */
function brandColorFromCssVars(css: string): { chromatic: string; any: string } {
  const vars = collectCssVars(css);
  let any = '';
  for (const name of BRAND_VAR_NAMES) {
    const raw = vars.get(`--${name}`);
    if (!raw) continue;
    const hex = resolveVar(raw, vars);
    if (isChromatic(hex)) return { chromatic: hex, any: any || hex };
    if (!any && isUsable(hex)) any = hex;
  }
  return { chromatic: '', any };
}

/** Most frequent saturated color across the CSS: a weak signal, used only when nothing else is found. */
function dominantCssColor(css: string): string {
  const counts = new Map<string, number>();
  for (const m of css.matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgba?\([^)]*\)/gi)) {
    const hex = parseCssColor(m[0]);
    if (!isChromatic(hex)) continue;
    counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  let best = '';
  let bestCount = 2; // require a color to appear at least 3 times
  for (const [hex, c] of counts) {
    if (c > bestCount) {
      best = hex;
      bestCount = c;
    }
  }
  return best;
}

async function loadSiteCss(html: string, pageUrl: string, deadline: number): Promise<string> {
  const inline = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
    .map((m) => m[1])
    .join('\n');
  const inlineStyleAttrs = Array.from(html.matchAll(/\sstyle=["']([^"']*--[^"']*)["']/gi))
    .map((m) => `x{${decodeHtml(m[1])}}`)
    .join('\n');
  const hrefs = Array.from(html.matchAll(/<link\b[^>]*>/gi))
    .map((m) => m[0])
    .filter((tag) => /\brel=["']?[^"'>]*stylesheet/i.test(tag))
    .map((tag) => resolveUrl(attr(tag, 'href'), pageUrl))
    .filter((u) => u && !/fonts\.googleapis|glyphs|icons?\.css|font-?awesome/i.test(u))
    .slice(0, 6);
  const sheets = await Promise.all(
    hrefs.map(async (u) => {
      const left = deadline - Date.now();
      if (left < 500) return '';
      const res = await fetchWithTimeout(u, Math.min(left, 4000), 'text/css,*/*;q=0.1');
      return res ? (await res.text()).slice(0, 1_500_000) : '';
    })
  );
  return [inline, inlineStyleAttrs, ...sheets].join('\n');
}

// ---------- Logo ----------

interface LogoCandidate {
  url: string;
  score: number;
  /** Inline SVG markup, when the logo is drawn inline. */
  svg?: string;
}

const MARK_PATTERN = /(favicon|apple-touch|touch-icon|mstile|mask-icon|[-_/]icon[-_.]|[-_/]mark[-_.]|logomark|symbol|glyph|badge|sprite)/i;
const NOT_OWN_LOGO = /(partner|client|customer|award|badge|fdic|equal-housing|certif|payment|visa|mastercard|paypal|app-?store|google-?play|social|facebook|twitter|linkedin|instagram|youtube|tiktok)/i;

function svgToDataUri(svg: string): string {
  let s = svg.replace(/\s(aria-hidden|focusable|class|data-[a-z-]+)="[^"]*"/gi, '');
  if (!/xmlns=/.test(s)) s = s.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;utf8,${encodeURIComponent(s)}`;
}

/** Picks the best source from an <img>/<source> tag (lazy-loading attributes and srcset included). */
function imgSrc(tag: string): string {
  const srcset = attr(tag, 'srcset') || attr(tag, 'data-srcset');
  const direct = attr(tag, 'data-src') || attr(tag, 'data-lazy-src') || attr(tag, 'src');
  if (direct && !/^data:/i.test(direct)) return direct;
  if (srcset) {
    const last = srcset.split(/,\s+(?=\S)/).pop()?.trim().split(/\s+/)[0];
    if (last && !/^data:/i.test(last)) return last;
  }
  return '';
}

/** Logo images and inline SVGs inside an HTML fragment, scored (higher is better). */
function logoCandidatesIn(fragment: string, pageUrl: string, baseScore: number): LogoCandidate[] {
  const out: LogoCandidate[] = [];
  for (const m of fragment.matchAll(/<(img|source)\b[^>]*>/gi)) {
    const tag = m[0];
    const url = resolveUrl(imgSrc(tag), pageUrl);
    if (!url) continue;
    const blob = `${url} ${attr(tag, 'alt')} ${attr(tag, 'class')} ${attr(tag, 'id')}`;
    if (NOT_OWN_LOGO.test(blob)) continue;
    let score = baseScore;
    if (/logo/i.test(blob)) score += 6;
    if (MARK_PATTERN.test(url)) score -= 8;
    if (/\.svg(\?|$)/i.test(url)) score += 2;
    if (/white|inverse|reverse|negative|light-?logo|footer/i.test(blob)) score -= 4;
    const w = parseInt(attr(tag, 'width'), 10);
    const h = parseInt(attr(tag, 'height'), 10);
    if (w && h) {
      if (w / h >= 1.8) score += 4; // a wordmark is wide; a logomark is square
      else if (w / h <= 1.2) score -= 3;
    }
    out.push({ url, score });
  }
  // <svg><image href="..."> (e.g. Target)
  for (const m of fragment.matchAll(/<image\b[^>]*>/gi)) {
    const url = resolveUrl(attr(m[0], 'href') || attr(m[0], 'xlink:href'), pageUrl);
    if (url) out.push({ url, score: baseScore + (MARK_PATTERN.test(url) ? -4 : 0) });
  }
  // Inline SVG logos (e.g. Nike)
  for (const m of fragment.matchAll(/<svg\b[\s\S]*?<\/svg>/gi)) {
    const svg = m[0];
    if (svg.length > 60_000 || !/<(path|g|text|polygon|rect|circle)\b/i.test(svg)) continue;
    if (/<image\b/i.test(svg)) continue; // handled above
    const vb = attr(svg.slice(0, 400), 'viewBox').split(/[\s,]+/).map(Number);
    const ratio = vb.length === 4 && vb[3] ? vb[2] / vb[3] : 1;
    let score = baseScore - 2 + (/logo|brand/i.test(svg.slice(0, 400)) ? 4 : 0);
    if (ratio >= 1.8) score += 4;
    out.push({ url: svgToDataUri(svg), score, svg });
  }
  return out;
}

/** Elements that link to the site's home page (where the logo nearly always lives). */
function homeLinkFragments(html: string, pageUrl: string): string[] {
  const page = new URL(pageUrl);
  const fragments: string[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = m[1];
    const href = attr(` ${attrs}`, 'href');
    const label = `${attr(` ${attrs}`, 'aria-label')} ${attr(` ${attrs}`, 'title')} ${attr(` ${attrs}`, 'class')} ${attr(` ${attrs}`, 'id')}`;
    let isHome = /\b(home|homepage|logo|brand)\b/i.test(label);
    if (!isHome && href) {
      try {
        const u = new URL(href, pageUrl);
        const sameSite = u.hostname.replace(/^www\./, '') === page.hostname.replace(/^www\./, '');
        const segs = u.pathname.split('/').filter(Boolean);
        // "/", "/en/", "/en-us/", "/ca/" and similar locale roots
        isHome = sameSite && (segs.length === 0 || (segs.length === 1 && /^[a-z]{2}([-_][a-z]{2,4})?$/i.test(segs[0])));
      } catch {
        /* ignore */
      }
    }
    if (isHome && /<(img|svg|picture|source)\b/i.test(m[2])) fragments.push(m[2]);
    if (fragments.length >= 6) break;
  }
  return fragments;
}

function jsonLdLogo(html: string, pageUrl: string): string {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1]);
      const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const node = queue.shift() as Record<string, unknown> | null;
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) queue.push(...(node['@graph'] as unknown[]));
        if (node.publisher && typeof node.publisher === 'object') queue.push(node.publisher);
        const logo = node.logo as unknown;
        const raw =
          typeof logo === 'string'
            ? logo
            : logo && typeof logo === 'object'
              ? String((logo as Record<string, unknown>).url || (logo as Record<string, unknown>).contentUrl || '')
              : '';
        const url = resolveUrl(raw, pageUrl);
        if (url && !MARK_PATTERN.test(url)) return url;
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  }
  return '';
}

function stripFooter(html: string): string {
  return html.replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ');
}

export function findLogo(html: string, pageUrl: string): LogoCandidate | null {
  const body = stripFooter(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' '));

  // 1. The image inside the link back to the home page, in the header/nav
  const homeCandidates = homeLinkFragments(body, pageUrl).flatMap((f, i) => logoCandidatesIn(f, pageUrl, 30 - i));
  // 2. Anything marked "logo" inside <header>
  const header = body.match(/<header\b[\s\S]*?<\/header>/i)?.[0] || '';
  const headerCandidates = logoCandidatesIn(header, pageUrl, 10).filter(
    (c) => (c.svg ? /logo|brand/i.test(c.svg.slice(0, 400)) : /logo/i.test(c.url)) || c.score >= 16
  );
  const best = [...homeCandidates, ...headerCandidates].sort((a, b) => b.score - a.score)[0];
  if (best && best.score > 0) return best;

  // 3. Organization logo from structured data
  const ld = jsonLdLogo(html, pageUrl);
  if (ld) return { url: ld, score: 5 };

  // 4. Any image marked "logo" elsewhere on the page (not in the footer, not a partner logo)
  const pageLogo = logoCandidatesIn(body, pageUrl, 0)
    .filter((c) => !c.svg && c.score >= 6)
    .sort((a, b) => b.score - a.score)[0];
  if (pageLogo) return pageLogo;

  // 5. og:logo, then the largest touch icon
  const ogLogo = resolveUrl(metaContent(html, 'og:logo'), pageUrl);
  if (ogLogo) return { url: ogLogo, score: 1 };
  const touch = html.match(/<link\b[^>]*rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*>/i)?.[0];
  const touchUrl = touch ? resolveUrl(attr(touch, 'href'), pageUrl) : '';
  if (touchUrl) return { url: touchUrl, score: 0 };
  return best || null;
}

// ---------- Color from the logo itself ----------

function colorFromSvg(svg: string): { chromatic: string; any: string } {
  const counts = new Map<string, number>();
  for (const m of svg.matchAll(/(?:fill|stroke|stop-color|color)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))/gi)) {
    const hex = parseCssColor(m[1]);
    if (hex) counts.set(hex, (counts.get(hex) || 0) + 1);
  }
  const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([h]) => h);
  // Shapes with no fill (or fill="currentColor") render black by default
  const fallback = /<(path|polygon|rect|circle|text)\b/i.test(svg) ? '#111111' : '';
  return { chromatic: ranked.find(isChromatic) || '', any: ranked.find(isUsable) || fallback };
}

/** Dominant color of a raster logo, using sharp when it is available. */
async function colorFromRaster(buf: Buffer): Promise<{ chromatic: string; any: string }> {
  try {
    const sharp = (await import('sharp')).default;
    const { data, info } = await sharp(buf, { animated: false })
      .resize(96, 96, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const chroma = new Map<string, number>();
    const all = new Map<string, number>();
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 3] < 200) continue; // skip transparent pixels
      // Quantize to merge anti-aliasing noise
      const q: RGB = [data[i] & 0xf8, data[i + 1] & 0xf8, data[i + 2] & 0xf8];
      const hex = toHex(q);
      if (!isUsable(hex)) continue;
      all.set(hex, (all.get(hex) || 0) + 1);
      if (isChromatic(hex)) chroma.set(hex, (chroma.get(hex) || 0) + 1);
    }
    const top = (m: Map<string, number>) => Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const totalAll = Array.from(all.values()).reduce((a, b) => a + b, 0);
    const chromaTop = top(chroma);
    // Only trust a chromatic color that covers a real share of the logo
    const chromatic = chromaTop && (chroma.get(chromaTop) || 0) >= totalAll * 0.05 ? chromaTop : '';
    return { chromatic, any: top(all) };
  } catch {
    return { chromatic: '', any: '' };
  }
}

async function colorFromLogo(logo: LogoCandidate | null, deadline: number): Promise<{ chromatic: string; any: string }> {
  if (!logo) return { chromatic: '', any: '' };
  if (logo.svg) return colorFromSvg(logo.svg);
  const left = deadline - Date.now();
  if (left < 500) return { chromatic: '', any: '' };
  const res = await fetchWithTimeout(logo.url, Math.min(left, 5000), 'image/*,*/*;q=0.5');
  if (!res) return { chromatic: '', any: '' };
  const type = res.headers.get('content-type') || '';
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 5_000_000) return { chromatic: '', any: '' };
  const text = buf.subarray(0, 300).toString('utf8');
  if (/svg/i.test(type) || /<svg\b|<\?xml/i.test(text)) return colorFromSvg(buf.toString('utf8'));
  return colorFromRaster(buf);
}

// ---------- Site name ----------

export function extractSiteName(html: string, pageUrl: string): string {
  const ogName = metaContent(html, 'og:site_name') || metaContent(html, 'application-name');
  if (ogName) return ogName;
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (title) {
    // Titles look like "Page | Brand" or "Brand - tagline": the brand is usually the shortest part
    const parts = decodeHtml(title).split(/\s[|\-–—:]\s/).map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts.reduce((a, b) => (b.length < a.length ? b : a));
  }
  return new URL(pageUrl).hostname.replace(/^www\./, '');
}

// ---------- Entry point ----------

export interface BrandResult {
  websiteUrl: string;
  siteName: string;
  logoUrl: string;
  brandColor: string;
  colorSource: string;
  note?: string;
}

export async function grabBrand(url: string, budgetMs = 15_000): Promise<BrandResult> {
  const deadline = Date.now() + budgetMs;
  const res = await fetchWithTimeout(url, 8000, 'text/html,application/xhtml+xml');
  const host = new URL(url).hostname;
  if (!res) {
    return {
      websiteUrl: url,
      siteName: host.replace(/^www\./, ''),
      logoUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`,
      brandColor: DEFAULT_BRAND_COLOR,
      colorSource: 'default',
      note: 'Could not read the site (it may block automated requests). Fell back to its favicon; set the logo and color manually.',
    };
  }
  const pageUrl = res.url || url;
  const html = (await res.text()).slice(0, 1_500_000);
  const blocked = /<title>\s*(attention required|just a moment|access denied)/i.test(html);

  const logo = findLogo(html, pageUrl);
  const [css, logoColor] = await Promise.all([loadSiteCss(html, pageUrl, deadline), colorFromLogo(logo, deadline)]);

  const theme = parseCssColor(metaContent(html, 'theme-color'));
  const tile = parseCssColor(metaContent(html, 'msapplication-TileColor'));
  const cssVar = brandColorFromCssVars(css);

  // Ordered by reliability: explicit brand declarations, then the logo's own color, then weaker signals.
  const choices: Array<[string, string]> = [
    [isChromatic(theme) ? theme : '', 'theme-color meta tag'],
    [cssVar.chromatic, 'primary/brand CSS variable'],
    [isChromatic(tile) ? tile : '', 'msapplication-TileColor meta tag'],
    [logoColor.chromatic, 'logo'],
    [cssVar.any, 'primary/brand CSS variable'],
    [logoColor.any, 'logo'],
    [dominantCssColor(css), 'most used color in the site CSS'],
    [isUsable(theme) ? theme : '', 'theme-color meta tag'],
  ];
  const [brandColor, colorSource] = choices.find(([c]) => c) || [DEFAULT_BRAND_COLOR, 'default'];

  const logoUrl = logo?.url || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
  return {
    websiteUrl: pageUrl,
    siteName: extractSiteName(html, pageUrl),
    logoUrl,
    brandColor,
    colorSource,
    ...(blocked || !logo
      ? { note: 'The site limited what could be read; check the logo and color and adjust them if needed.' }
      : {}),
  };
}

import { NextRequest, NextResponse } from 'next/server';

function resolveUrl(href: string | undefined, base: string): string {
  if (!href) return '';
  try {
    return new URL(href.trim(), base).toString();
  } catch {
    return '';
  }
}

function normalizeHexColor(raw: string | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim();
  const hex6 = cleaned.match(/^#([0-9a-fA-F]{6})$/);
  if (hex6) return `#${hex6[1].toLowerCase()}`;
  const hex3 = cleaned.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return '';
}

function extractMeta(html: string, attrName: string, attrValue: string): string {
  const re1 = new RegExp(
    `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']+)["'][^>]*>`,
    'i'
  );
  const m1 = html.match(re1);
  if (m1?.[1]) return m1[1].trim();

  const re2 = new RegExp(
    `<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${attrValue}["'][^>]*>`,
    'i'
  );
  const m2 = html.match(re2);
  return m2?.[1]?.trim() || '';
}

function extractImgSrc(tag: string): string {
  const srcMatch =
    tag.match(/\bsrc=["']([^"']+)["']/i) ||
    tag.match(/\bdata-src=["']([^"']+)["']/i) ||
    tag.match(/\bdata-lazy-src=["']([^"']+)["']/i);
  if (srcMatch?.[1] && !srcMatch[1].startsWith('data:')) {
    return srcMatch[1].trim();
  }
  const srcsetMatch = tag.match(/\bsrcset=["']([^"']+)["']/i);
  if (srcsetMatch?.[1]) {
    const first = srcsetMatch[1].split(',')[0]?.trim().split(/\s+/)[0];
    if (first && !first.startsWith('data:')) return first;
  }
  return '';
}

function isLikelyIconOrMark(url: string): boolean {
  return /(favicon|apple-touch-icon|icon-\d+|mask-icon|mstile|symbol|mark\.)/i.test(url);
}

function extractJsonLdLogo(html: string, finalUrl: string): string {
  const scripts = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of scripts) {
    try {
      const parsed = JSON.parse(m[1]);
      const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const node = queue.shift();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) queue.push(...node['@graph']);
        const logo = node.logo;
        if (typeof logo === 'string' && logo.trim()) {
          const resolved = resolveUrl(logo, finalUrl);
          if (resolved && !isLikelyIconOrMark(resolved)) return resolved;
        } else if (logo && typeof logo === 'object' && typeof logo.url === 'string') {
          const resolved = resolveUrl(logo.url, finalUrl);
          if (resolved && !isLikelyIconOrMark(resolved)) return resolved;
        }
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }
  return '';
}

function findLogoImgInFragment(fragment: string, finalUrl: string): string {
  const candidates: Array<{ url: string; score: number }> = [];
  for (const match of fragment.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const src = extractImgSrc(tag);
    if (!src) continue;
    const resolved = resolveUrl(src, finalUrl);
    if (!resolved || isLikelyIconOrMark(resolved)) continue;

    const hasLogoAttr = /logo/i.test(tag);
    if (!hasLogoAttr) continue;

    let score = 10;
    if (/\.svg(\?|$)/i.test(resolved)) score += 5;
    if (/header|navbar|brand/i.test(tag)) score += 3;
    if (/white|inverse|footer/i.test(tag)) score -= 2;
    candidates.push({ url: resolved, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url || '';
}

function extractLogo(html: string, finalUrl: string): string {
  // 1. Official logo inside <header> or <nav>
  const headerMatch = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/i);
  if (headerMatch?.[0]) {
    const headerLogo = findLogoImgInFragment(headerMatch[0], finalUrl);
    if (headerLogo) return headerLogo;
  }

  // 2. Schema.org Organization / Publisher official logo in JSON-LD
  const jsonLdLogo = extractJsonLdLogo(html, finalUrl);
  if (jsonLdLogo) return jsonLdLogo;

  // 3. Any <img> with "logo" in the full page (skipping favicons/marks)
  const pageLogo = findLogoImgInFragment(html, finalUrl);
  if (pageLogo) return pageLogo;

  // 4. og:logo or og:image
  const ogLogo = extractMeta(html, 'property', 'og:logo');
  if (ogLogo) return resolveUrl(ogLogo, finalUrl);

  const ogImg = extractMeta(html, 'property', 'og:image');
  if (ogImg) return resolveUrl(ogImg, finalUrl);

  // 5. Last resort: apple-touch-icon / favicon
  const iconMatch = html.match(/<link[^>]*rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>/i);
  if (iconMatch?.[1]) return resolveUrl(iconMatch[1], finalUrl);

  try {
    const host = new URL(finalUrl).hostname;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
  } catch {
    return '';
  }
}

function extractColor(html: string): string {
  const themeColor = normalizeHexColor(extractMeta(html, 'name', 'theme-color'));
  if (themeColor && themeColor !== '#ffffff' && themeColor !== '#000000') return themeColor;

  const tileColor = normalizeHexColor(extractMeta(html, 'name', 'msapplication-TileColor'));
  if (tileColor && tileColor !== '#ffffff' && tileColor !== '#000000') return tileColor;

  const styleBlocks = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
    .map((m) => m[1])
    .join('\n');

  const varMatch = styleBlocks.match(
    /--(?:primary|brand|accent|theme)[a-z0-9_-]*\s*:\s*(#[0-9a-fA-F]{3,6})\b/i
  );
  if (varMatch?.[1]) {
    const hex = normalizeHexColor(varMatch[1]);
    if (hex && hex !== '#ffffff' && hex !== '#000000') return hex;
  }

  return themeColor || tileColor || '#0057b8';
}

function extractSiteName(html: string, finalUrl: string): string {
  const ogName = extractMeta(html, 'property', 'og:site_name');
  if (ogName) return ogName;
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch?.[1]) {
    return titleMatch[1].trim().split(/[|\-–—]/)[0].trim();
  }
  try {
    return new URL(finalUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export async function GET(req: NextRequest) {
  const rawUrl = req.nextUrl.searchParams.get('url')?.trim() || '';
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid website URL' }, { status: 400 });
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return NextResponse.json({ error: 'Only http/https URLs are supported' }, { status: 400 });
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.endsWith('.local')
  ) {
    return NextResponse.json({ error: 'Private or local addresses are not supported' }, { status: 400 });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timeoutId);

    const finalUrl = res.url || parsed.toString();
    const html = (await res.text()).slice(0, 350000);

    return NextResponse.json({
      websiteUrl: finalUrl,
      siteName: extractSiteName(html, finalUrl),
      logoUrl: extractLogo(html, finalUrl),
      brandColor: extractColor(html),
    });
  } catch {
    clearTimeout(timeoutId);
    return NextResponse.json({
      websiteUrl: parsed.toString(),
      siteName: parsed.hostname.replace(/^www\./, ''),
      logoUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=128`,
      brandColor: '#0057b8',
      note: 'Could not read full HTML (site may block bots); fell back to favicon.',
    });
  }
}

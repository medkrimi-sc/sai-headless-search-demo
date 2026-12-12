import type { SearchService } from '@sitecore-content-sdk/search';
import type { NormalizedSearchResult } from './sitecore-search';

/**
 * Explains why a result ranks where it does, for demos. The Search API doesn't say which results a
 * rule placed, so this works it out:
 *
 * - Pinned: a pin rule shows its item for every query, so a query that matches nothing returns only
 *   pinned items. One such probe per source (cached briefly) lists them.
 * - Boosted: on the first page of a relevance-ranked keyword search, a result whose title doesn't
 *   contain the search term but that ranks above one whose title does is being lifted by a rule.
 */

export interface RankingExplanation {
  kind: 'pinned' | 'boosted';
  /** 1-based position in the full result list. */
  position: number;
  /** Plain-language reason, shown in the tooltip. */
  reason: string;
  /** Rule name the presenter set in Settings, if any. */
  ruleName?: string;
}

export type ExplainedResult = NormalizedSearchResult & { ranking?: RankingExplanation };

const PROBE_TTL_MS = 60_000;
const probeCache = new Map<string, { at: number; ids: Promise<Set<string>> }>();

/** Ids of the results pinned for this index, found with a query that matches no content. */
export function pinnedIds(service: SearchService, searchIndexId: string, cacheKey: string, locale?: string): Promise<Set<string>> {
  const hit = probeCache.get(cacheKey);
  if (hit && Date.now() - hit.at < PROBE_TTL_MS) return hit.ids;
  const ids = (async () => {
    try {
      const res = await service.search(
        { searchIndexId, keyphrase: 'zqxjvkwpq7f3k', limit: 20, offset: 0, ...(locale ? { locale } : {}) },
        { signal: AbortSignal.timeout(5000) }
      );
      const docs = (res.results || []) as Array<Record<string, unknown>>;
      // A large result set means the index matched the probe text itself: no pin signal then
      if (docs.length === 0 || docs.length > 10) return new Set<string>();
      return new Set(docs.map((d) => String(d.id ?? '')).filter(Boolean));
    } catch {
      return new Set<string>();
    }
  })();
  probeCache.set(cacheKey, { at: Date.now(), ids });
  if (probeCache.size > 200) probeCache.clear();
  return ids;
}

function terms(keyphrase: string): string[] {
  return keyphrase
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3)
    .map((t) => (t.length > 4 ? t.replace(/s$/, '') : t));
}

export function explainRanking(
  results: NormalizedSearchResult[],
  opts: { pinned: Set<string>; keyphrase: string; offset: number; relevanceOrder: boolean }
): ExplainedResult[] {
  const out: ExplainedResult[] = results.map((r) => ({ ...r }));
  const id = (r: NormalizedSearchResult) => String((r.raw as Record<string, unknown>)?.id ?? r.id);

  out.forEach((r, i) => {
    if (!opts.pinned.has(id(r))) return;
    const position = opts.offset + i + 1;
    r.ranking = {
      kind: 'pinned',
      position,
      reason: opts.relevanceOrder
        ? `A pin rule holds this item in position ${position}. It appears for every search, even ones it doesn't match.`
        : 'A pin rule promotes this item. It appears for every search, even ones it doesn\'t match.',
    };
  });

  const words = terms(opts.keyphrase);
  if (!opts.relevanceOrder || opts.offset > 0 || words.length === 0) return out;
  const titleMatches = (r: NormalizedSearchResult) => words.some((w) => r.name.toLowerCase().includes(w));
  const firstMatch = out.findIndex((r) => !r.ranking && titleMatches(r));
  if (firstMatch <= 0) return out;
  const anchor = out[firstMatch];
  for (let i = 0; i < firstMatch; i++) {
    const r = out[i];
    if (r.ranking || titleMatches(r)) continue;
    r.ranking = {
      kind: 'boosted',
      position: i + 1,
      reason: `A boost rule lifts this item: it ranks above "${anchor.name}", which has "${opts.keyphrase.trim()}" in its title, while its own title doesn't.`,
    };
  }
  return out;
}

/** Optional names for rules, set per source in Settings: "pattern = Rule name", one per line. */
export interface RuleNote {
  kind: 'pinned' | 'boosted' | null;
  pattern: string;
  label: string;
}

export function parseRuleNotes(text: string | undefined): RuleNote[] {
  if (!text) return [];
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const m = line.match(/^(?:(pin(?:ned)?|boost(?:ed)?)\s*:\s*)?(.+?)\s*=\s*(.+)$/i);
      if (!m) return null;
      const kind = m[1] ? (/^pin/i.test(m[1]) ? 'pinned' : 'boosted') : null;
      return { kind, pattern: m[2].toLowerCase(), label: m[3] } as RuleNote;
    })
    .filter((n): n is RuleNote => Boolean(n));
}

export function matchRuleNote(notes: RuleNote[], url: string, name: string): RuleNote | null {
  const hay = `${url} ${name}`.toLowerCase();
  return notes.find((n) => hay.includes(n.pattern)) ?? null;
}

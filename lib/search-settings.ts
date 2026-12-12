export interface SavedSearchSource {
  id: string;
  name: string;
  contextId: string;
  searchIndexId: string;
  locale?: string;
  websiteUrl?: string;
  logoUrl?: string;
  brandColor?: string;
  /**
   * Optional names for this source's pin and boost rules, shown in result tooltips during demos.
   * One per line: "url or title fragment = Rule name", optionally prefixed "pin:" or "boost:".
   */
  ruleNotes?: string;
}

export interface BrowserSearchSettings {
  sources: SavedSearchSource[];
  activeSourceId: string | null;
  showDebug: boolean;
}

const STORAGE_KEY = 'sai_search_settings_v1';
/** Earlier key; settings saved under it are moved to STORAGE_KEY on first load. */
const LEGACY_STORAGE_KEY = 'watts_sitecore_search_settings_v1';

/** The built-in demo source. Its IDs always come from the server environment. */
export const DEFAULT_SOURCE_ID = 'src_mxjfe27j_w2tuz';

export const DEFAULT_SETTINGS: BrowserSearchSettings = {
  sources: [
    {
      id: DEFAULT_SOURCE_ID,
      name: 'Prospera',
      // No IDs in code: with these empty, the server uses SITECORE_EDGE_CONTEXT_ID and
      // SITECORE_SEARCH_INDEX_ID from its environment, so they never reach the browser or the repo.
      contextId: '',
      searchIndexId: '',
      websiteUrl: 'https://prospera-sym.vercel.app/',
      logoUrl:
        'https://prospera-sym.vercel.app/api/media?src=https%3A%2F%2Fxmc-scaiseuse1203d-sitecoreais98b8-prod725f.sitecorecloud.io%2F-%2Fmedia%2FProject%2Findustry-verticals%2Fprospera%2Fpages%2Fprospera-dark1.png%3Fh%3D1728%26iar%3D0%26w%3D7708%26ttc%3D63932616565%26tt%3DF7338E79E76C7ED1B631D7F7B87AC74D%26hash%3D07F150B32179187D2A9DE00BEBE76CAE',
      brandColor: '#321e37',
    },
  ],
  activeSourceId: DEFAULT_SOURCE_ID,
  showDebug: true,
};

export function loadSearchSettings(): BrowserSearchSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    let raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        window.localStorage.setItem(STORAGE_KEY, raw);
        window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    }
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BrowserSearchSettings>;
    // Browsers that saved the built-in source before its IDs moved to the server
    // still hold them; drop them so they're neither shown nor sent.
    const sources = (Array.isArray(parsed.sources) ? parsed.sources : []).map((s) =>
      s.id === DEFAULT_SOURCE_ID ? { ...s, contextId: '', searchIndexId: '' } : s
    );
    const activeSourceId =
      typeof parsed.activeSourceId === 'string' && sources.some((s) => s.id === parsed.activeSourceId)
        ? parsed.activeSourceId
        : sources[0]?.id || null;
    return {
      sources,
      activeSourceId,
      showDebug: Boolean(parsed.showDebug),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSearchSettings(settings: BrowserSearchSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new Event('search-settings-changed'));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function resetSearchSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('search-settings-changed'));
  } catch {
    // Ignore
  }
}

export function getActiveSearchSource(settings?: BrowserSearchSettings): SavedSearchSource | null {
  const s = settings || loadSearchSettings();
  if (!s.activeSourceId) return null;
  return s.sources.find((src) => src.id === s.activeSourceId) || null;
}

export function buildSearchOverrideHeaders(source: SavedSearchSource | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!source) return headers;
  if (source.contextId?.trim()) headers['x-sitecore-context-id'] = source.contextId.trim();
  if (source.searchIndexId?.trim()) headers['x-sitecore-index-id'] = source.searchIndexId.trim();
  if (source.locale?.trim()) headers['x-sitecore-locale'] = source.locale.trim();
  if (source.websiteUrl?.trim()) headers['x-source-website-url'] = source.websiteUrl.trim();
  return headers;
}

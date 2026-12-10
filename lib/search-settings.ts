export interface SavedSearchSource {
  id: string;
  name: string;
  contextId: string;
  searchIndexId: string;
  locale?: string;
  websiteUrl?: string;
  logoUrl?: string;
  brandColor?: string;
}

export interface BrowserSearchSettings {
  sources: SavedSearchSource[];
  activeSourceId: string | null;
  showDebug: boolean;
}

const STORAGE_KEY = 'watts_sitecore_search_settings_v1';

export const DEFAULT_SETTINGS: BrowserSearchSettings = {
  sources: [
    {
      id: 'src_mxhr67m1_y1iyi',
      name: 'Watts Water',
      contextId: 'REDACTED_CONTEXT_ID',
      searchIndexId: 'REDACTED_SEARCH_INDEX_ID',
      websiteUrl: 'https://watts.com/',
      logoUrl:
        'https://www.watts.ca/dfsmedia/0533dbba17714b1ab581ab07a4cbb521/658646-50061/639305400830000000',
      brandColor: '#0057b8',
    },
    {
      id: 'src_mxhrkkum_ggxyo',
      name: 'Bright Horizons',
      contextId: 'REDACTED_CONTEXT_ID',
      searchIndexId: 'REDACTED_SEARCH_INDEX_ID',
      websiteUrl: 'https://www.brighthorizons.com/',
      logoUrl:
        'https://www.brighthorizons.com/-/media/images/placeholder/logos/logo-pinned-nav.png',
      brandColor: '#ffc40d',
    },
  ],
  activeSourceId: 'src_mxhrkkum_ggxyo',
  showDebug: true,
};

export function loadSearchSettings(): BrowserSearchSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BrowserSearchSettings>;
    const sources = Array.isArray(parsed.sources) ? parsed.sources : [];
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
    window.dispatchEvent(new Event('watts-search-settings-changed'));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function resetSearchSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('watts-search-settings-changed'));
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
  return headers;
}

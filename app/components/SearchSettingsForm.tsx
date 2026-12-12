'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SOURCE_ID,
  loadSearchSettings,
  resetSearchSettings,
  saveSearchSettings,
  type BrowserSearchSettings,
  type SavedSearchSource,
} from '@/lib/search-settings';

function createId(): string {
  return `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function SearchSettingsForm() {
  const searchParams = useSearchParams();
  const [settings, setSettings] = useState<BrowserSearchSettings>({
    sources: [],
    activeSourceId: null,
    showDebug: false,
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [contextId, setContextId] = useState('');
  const [searchIndexId, setSearchIndexId] = useState('');
  const [locale, setLocale] = useState('');
  const [ruleNotes, setRuleNotes] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [brandColor, setBrandColor] = useState('#0057b8');
  const [grabbingBrand, setGrabbingBrand] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [importJsonText, setImportJsonText] = useState('');

  useEffect(() => {
    const loaded = loadSearchSettings();
    setSettings(loaded);
    setShowDebug(loaded.showDebug);

    const sharedContextId = searchParams.get('contextId')?.trim();
    const sharedSourceId = searchParams.get('sourceId')?.trim();
    const sharedName = searchParams.get('name')?.trim();
    const sharedLocale = searchParams.get('locale')?.trim();
    const sharedWebsite = searchParams.get('websiteUrl')?.trim();
    const sharedLogo = searchParams.get('logoUrl')?.trim();
    const sharedColor = searchParams.get('brandColor')?.trim();
    const sharedDebug = searchParams.get('debug');

    if (sharedContextId || sharedSourceId) {
      setEditingId(null);
      setName(sharedName || 'Shared source');
      setContextId(sharedContextId || '');
      setSearchIndexId(sharedSourceId || '');
      setLocale(sharedLocale || '');
      setRuleNotes(searchParams.get('rules') || '');
      setWebsiteUrl(sharedWebsite || '');
      setLogoUrl(sharedLogo || '');
      setBrandColor(sharedColor || '#0057b8');
      if (sharedDebug === '1' || sharedDebug === 'true') {
        setShowDebug(true);
      }
      setStatusMessage('Loaded settings from share link. Click "Save settings" to store in this browser.');
      return;
    }

    const active = loaded.sources.find((s) => s.id === loaded.activeSourceId) || loaded.sources[0];
    if (active) {
      setEditingId(active.id);
      setName(active.name);
      setContextId(active.contextId);
      setSearchIndexId(active.searchIndexId);
      setLocale(active.locale || '');
      setRuleNotes(active.ruleNotes || '');
      setWebsiteUrl(active.websiteUrl || '');
      setLogoUrl(active.logoUrl || '');
      setBrandColor(active.brandColor || '#0057b8');
    }
  }, [searchParams]);

  function persist(next: BrowserSearchSettings, msg: string) {
    setSettings(next);
    saveSearchSettings(next);
    setStatusMessage(msg);
  }

  async function handleGrabBrand() {
    const target = websiteUrl.trim();
    if (!target) {
      setStatusMessage('Enter a website URL first (e.g. https://www.example.com).');
      return;
    }
    setGrabbingBrand(true);
    setStatusMessage('');
    try {
      const res = await fetch(`/api/brand?url=${encodeURIComponent(target)}`);
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error || 'Could not grab brand info from that URL.');
        return;
      }
      if (data.logoUrl) setLogoUrl(data.logoUrl);
      if (data.brandColor) setBrandColor(data.brandColor);
      if (!name.trim() && data.siteName) setName(data.siteName);
      setStatusMessage(
        data.note ||
          `Grabbed logo and brand color ${data.brandColor || '#0057b8'}${data.colorSource ? ` (from ${data.colorSource})` : ''} from ${data.siteName || target}.`
      );
    } catch {
      setStatusMessage('Failed to reach brand fetcher.');
    } finally {
      setGrabbingBrand(false);
    }
  }

  function handleSave(asNew = false) {
    const cleanContextId = contextId.trim();
    const cleanIndexId = searchIndexId.trim();
    const cleanLocale = locale.trim();
    const cleanWebsite = websiteUrl.trim();
    const cleanLogo = logoUrl.trim();
    const cleanColor = brandColor.trim();
    const cleanName = name.trim() || `Source ${settings.sources.length + 1}`;

    // Both empty is allowed: the server then uses its own environment settings
    if (Boolean(cleanContextId) !== Boolean(cleanIndexId)) {
      setStatusMessage('Provide both the Sitecore Edge context ID and the Search source ID, or leave both empty to use the server settings.');
      return;
    }

    const brandFields = {
      ...(cleanLocale ? { locale: cleanLocale } : { locale: undefined }),
      ruleNotes: ruleNotes.trim() || undefined,
      ...(cleanWebsite ? { websiteUrl: cleanWebsite } : { websiteUrl: undefined }),
      ...(cleanLogo ? { logoUrl: cleanLogo } : { logoUrl: undefined }),
      ...(cleanColor ? { brandColor: cleanColor } : { brandColor: undefined }),
    };

    let nextSources: SavedSearchSource[];
    let nextActiveId: string;

    if (!asNew && editingId && settings.sources.some((s) => s.id === editingId)) {
      nextSources = settings.sources.map((s) =>
        s.id === editingId
          ? {
              ...s,
              name: cleanName,
              contextId: cleanContextId,
              searchIndexId: cleanIndexId,
              ...brandFields,
            }
          : s
      );
      nextActiveId = editingId;
    } else {
      const newSrc: SavedSearchSource = {
        id: createId(),
        name: cleanName,
        contextId: cleanContextId,
        searchIndexId: cleanIndexId,
        ...brandFields,
      };
      nextSources = [...settings.sources, newSrc];
      nextActiveId = newSrc.id;
      setEditingId(newSrc.id);
    }

    persist(
      {
        sources: nextSources,
        activeSourceId: nextActiveId,
        showDebug,
      },
      `Saved "${cleanName}" as active source in this browser.`
    );
  }

  function handleStartNewSource() {
    setEditingId(null);
    setName('');
    setContextId('');
    setSearchIndexId('');
    setLocale('');
    setRuleNotes('');
    setWebsiteUrl('');
    setLogoUrl('');
    setBrandColor('#0057b8');
    setStatusMessage('Creating a new source. Fill in the details and click "Save as new source".');
  }

  function handleEditSource(src: SavedSearchSource) {
    setEditingId(src.id);
    setName(src.name);
    setContextId(src.contextId);
    setSearchIndexId(src.searchIndexId);
    setLocale(src.locale || '');
    setRuleNotes(src.ruleNotes || '');
    setWebsiteUrl(src.websiteUrl || '');
    setLogoUrl(src.logoUrl || '');
    setBrandColor(src.brandColor || '#0057b8');
    setStatusMessage(`Editing "${src.name}". Make changes and click "Update source".`);
  }

  function handleSelectSource(src: SavedSearchSource) {
    setEditingId(src.id);
    setName(src.name);
    setContextId(src.contextId);
    setSearchIndexId(src.searchIndexId);
    setLocale(src.locale || '');
    setRuleNotes(src.ruleNotes || '');
    setWebsiteUrl(src.websiteUrl || '');
    setLogoUrl(src.logoUrl || '');
    setBrandColor(src.brandColor || '#0057b8');
    persist(
      {
        ...settings,
        activeSourceId: src.id,
        showDebug,
      },
      `Switched active source to "${src.name}".`
    );
  }

  function handleDeleteSource(id: string) {
    const nextSources = settings.sources.filter((s) => s.id !== id);
    const nextActiveId =
      settings.activeSourceId === id ? nextSources[0]?.id || null : settings.activeSourceId;
    const nextSettings: BrowserSearchSettings = {
      sources: nextSources,
      activeSourceId: nextActiveId,
      showDebug,
    };
    persist(nextSettings, 'Removed saved source.');

    const nextActive = nextSources.find((s) => s.id === nextActiveId) || null;
    if (nextActive) {
      setEditingId(nextActive.id);
      setName(nextActive.name);
      setContextId(nextActive.contextId);
      setSearchIndexId(nextActive.searchIndexId);
      setLocale(nextActive.locale || '');
      setRuleNotes(nextActive.ruleNotes || '');
      setWebsiteUrl(nextActive.websiteUrl || '');
      setLogoUrl(nextActive.logoUrl || '');
      setBrandColor(nextActive.brandColor || '#0057b8');
    } else {
      setEditingId(null);
      setName('');
      setContextId('');
      setSearchIndexId('');
      setLocale('');
      setRuleNotes('');
      setWebsiteUrl('');
      setLogoUrl('');
      setBrandColor('#0057b8');
    }
  }

  async function handleCopyShareLink() {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (name.trim()) params.set('name', name.trim());
    if (contextId.trim()) params.set('contextId', contextId.trim());
    if (searchIndexId.trim()) params.set('sourceId', searchIndexId.trim());
    if (locale.trim()) params.set('locale', locale.trim());
    if (ruleNotes.trim()) params.set('rules', ruleNotes.trim());
    if (websiteUrl.trim()) params.set('websiteUrl', websiteUrl.trim());
    if (logoUrl.trim()) params.set('logoUrl', logoUrl.trim());
    if (brandColor.trim()) params.set('brandColor', brandColor.trim());
    if (showDebug) params.set('debug', '1');
    const url = `${window.location.origin}/settings/?${params.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
      setStatusMessage('Share link copied to clipboard.');
    } catch {
      setStatusMessage(`Share link: ${url}`);
    }
  }

  async function handleCopyJson() {
    const json = JSON.stringify(settings, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setStatusMessage('Settings JSON copied to clipboard.');
    } catch {
      setImportJsonText(json);
      setStatusMessage('Could not access clipboard — JSON placed in the box below.');
    }
  }

  function handleDownloadJson() {
    const json = JSON.stringify(settings, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sitecoreai-search-settings.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusMessage('Downloaded sitecoreai-search-settings.json.');
  }

  function importJsonString(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) {
      setStatusMessage('Paste settings JSON or upload a .json file first.');
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      let incomingSources: SavedSearchSource[] = [];
      let nextShowDebug = showDebug;
      let nextActiveId: string | null = null;

      if (parsed && Array.isArray(parsed.sources)) {
        incomingSources = parsed.sources;
        if (typeof parsed.showDebug === 'boolean') nextShowDebug = parsed.showDebug;
        if (typeof parsed.activeSourceId === 'string') nextActiveId = parsed.activeSourceId;
      } else if (Array.isArray(parsed)) {
        incomingSources = parsed;
      } else if (parsed && typeof parsed === 'object' && parsed.contextId && parsed.searchIndexId) {
        incomingSources = [parsed as SavedSearchSource];
      }

      const valid = incomingSources
        .filter((s) => s && typeof s.contextId === 'string' && typeof s.searchIndexId === 'string')
        .map((s, idx) => ({
          id: s.id || createId(),
          name: (s.name || `Imported source ${idx + 1}`).trim(),
          contextId: s.contextId.trim(),
          searchIndexId: s.searchIndexId.trim(),
          ...(s.locale ? { locale: String(s.locale).trim() } : {}),
          ...(s.ruleNotes ? { ruleNotes: String(s.ruleNotes) } : {}),
          ...(s.websiteUrl ? { websiteUrl: String(s.websiteUrl).trim() } : {}),
          ...(s.logoUrl ? { logoUrl: String(s.logoUrl).trim() } : {}),
          ...(s.brandColor ? { brandColor: String(s.brandColor).trim() } : {}),
        }));

      if (valid.length === 0) {
        setStatusMessage('No valid sources found in JSON (each source needs contextId and searchIndexId).');
        return;
      }

      const resolvedActiveId =
        nextActiveId && valid.some((s) => s.id === nextActiveId) ? nextActiveId : valid[0].id;
      const active = valid.find((s) => s.id === resolvedActiveId) || valid[0];

      setEditingId(active.id);
      setName(active.name);
      setContextId(active.contextId);
      setSearchIndexId(active.searchIndexId);
      setLocale(active.locale || '');
      setRuleNotes(active.ruleNotes || '');
      setWebsiteUrl(active.websiteUrl || '');
      setLogoUrl(active.logoUrl || '');
      setBrandColor(active.brandColor || '#0057b8');
      setShowDebug(nextShowDebug);

      persist(
        {
          sources: valid,
          activeSourceId: resolvedActiveId,
          showDebug: nextShowDebug,
        },
        `Imported ${valid.length} source${valid.length > 1 ? 's' : ''} from JSON.`
      );
    } catch {
      setStatusMessage('Invalid JSON format. Please check your pasted text or file.');
    }
  }

  function handleImportJson() {
    importJsonString(importJsonText);
  }

  async function handleImportJsonFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportJsonText(text);
      importJsonString(text);
    } catch {
      setStatusMessage('Could not read the selected file.');
    } finally {
      e.target.value = '';
    }
  }

  function handleReset() {
    resetSearchSettings();
    const defaults = loadSearchSettings();
    setSettings(defaults);
    const active =
      defaults.sources.find((s) => s.id === defaults.activeSourceId) || defaults.sources[0] || null;
    if (active) {
      setEditingId(active.id);
      setName(active.name);
      setContextId(active.contextId);
      setSearchIndexId(active.searchIndexId);
      setLocale(active.locale || '');
      setRuleNotes(active.ruleNotes || '');
      setWebsiteUrl(active.websiteUrl || '');
      setLogoUrl(active.logoUrl || '');
      setBrandColor(active.brandColor || '#0057b8');
    } else {
      setEditingId(null);
      setName('');
      setContextId('');
      setSearchIndexId('');
      setLocale('');
      setRuleNotes('');
      setWebsiteUrl('');
      setLogoUrl('');
      setBrandColor('#0057b8');
    }
    setShowDebug(defaults.showDebug);
    setStatusMessage('Reset to default demo source (Prospera).');
  }

  return (
    <div className="settings-page">
      <div className="settings-nav">
        <Link href="/">← Home</Link>
        {' · '}
        <Link href="/search/">Search</Link>
      </div>

      <div className="settings-eyebrow">SETTINGS</div>
      <h1 className="settings-title">Search settings</h1>
      <p className="settings-subtitle">
        Set the Edge context and search source IDs for this browser. Give each source a name and optional website brand
        to switch easily.
      </p>

      <hr className="settings-divider" />

      <section className="saved-sources-section" style={{ marginTop: 0, paddingTop: 0, borderTop: 'none', marginBottom: '1.75rem' }}>
        <div className="facets-header" style={{ marginBottom: '0.75rem' }}>
          <h2 className="saved-sources-heading" style={{ margin: 0 }}>
            Saved sources ({settings.sources.length})
          </h2>
          <button type="button" onClick={handleStartNewSource} className="btn-outline">
            + New source
          </button>
        </div>

        {settings.sources.length === 0 ? (
          <p className="settings-note">
            No sources saved yet. Fill in the form below and click <strong>Save settings</strong>.
          </p>
        ) : (
          <ul className="saved-sources-list">
            {settings.sources.map((src) => {
              const isActive = src.id === settings.activeSourceId;
              const isEditing = src.id === editingId;
              return (
                <li key={src.id} className={`saved-source-item${isActive ? ' active' : ''}`}>
                  <div className="saved-source-info">
                    <div className="saved-source-name-row">
                      {src.logoUrl && (
                        <img src={src.logoUrl} alt="" className="saved-source-logo" />
                      )}
                      {src.brandColor && (
                        <span
                          className="brand-color-dot"
                          style={{ background: src.brandColor }}
                          title={src.brandColor}
                        />
                      )}
                      <strong>{src.name}</strong>
                      {isActive && <span className="badge badge-brand">Active</span>}
                      {isEditing && <span className="badge badge-cat">Editing</span>}
                      {src.locale && <span className="badge badge-cat">{src.locale}</span>}
                    </div>
                    <div className="saved-source-ids">
                      <span>Context: <code>{src.contextId || 'server setting'}</code></span>
                      <span>Source: <code>{src.searchIndexId || 'server setting'}</code></span>
                    </div>
                  </div>
                  <div className="saved-source-actions">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => handleSelectSource(src)}
                        className="btn-outline"
                      >
                        Use
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleEditSource(src)}
                      className="btn-outline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSource(src.id)}
                      className="btn-outline btn-danger-subtle"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <hr className="settings-divider" />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSave(false);
        }}
        className="settings-form"
      >
        <div className="settings-row">
          <div className="settings-field">
            <label htmlFor="source-name">Source name</label>
            <input
              id="source-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Main Catalog, Events, Blog..."
              className="settings-input"
            />
          </div>
          <div className="settings-field">
            <label htmlFor="source-locale">Locale (optional)</label>
            <input
              id="source-locale"
              type="text"
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
              placeholder="Leave blank for single-locale index (e.g. en)"
              className="settings-input"
            />
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-field">
            <label htmlFor="edge-context-id">Sitecore Edge context ID</label>
            <input
              id="edge-context-id"
              type="text"
              value={contextId}
              onChange={(e) => setContextId(e.target.value)}
              placeholder={editingId === DEFAULT_SOURCE_ID ? "Set on the server (hidden)" : "From the Developer settings tab in SitecoreAI Deploy"}
              className="settings-input settings-input-mono"
            />
          </div>
          <div className="settings-field">
            <label htmlFor="search-source-id">Search source ID</label>
            <input
              id="search-source-id"
              type="text"
              value={searchIndexId}
              onChange={(e) => setSearchIndexId(e.target.value)}
              placeholder={editingId === DEFAULT_SOURCE_ID ? "Set on the server (hidden)" : "e.g. 00000000-0000-0000-0000-000000000000"}
              className="settings-input settings-input-mono"
            />
          </div>
        </div>

        <div className="brand-grab-box">
          <div className="brand-grab-header">
            <strong>Brand appearance (optional)</strong>
            <span className="settings-note">Grab logo &amp; accent color from any website</span>
          </div>

          <div className="brand-grab-url-row">
            <input
              type="url"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://www.example.com"
              aria-label="Website URL to grab brand from"
              className="settings-input"
              style={{ flex: 1 }}
            />
            <button
              type="button"
              onClick={handleGrabBrand}
              disabled={grabbingBrand}
              className="btn-outline"
            >
              {grabbingBrand ? 'Grabbing...' : 'Grab brand'}
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-field">
              <label htmlFor="brand-logo-url">Logo URL</label>
              <div className="brand-logo-input-row">
                <input
                  id="brand-logo-url"
                  type="url"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://.../logo.png"
                  className="settings-input"
                  style={{ flex: 1 }}
                />
                {logoUrl && (
                  <img src={logoUrl} alt="Brand logo preview" className="brand-logo-preview" />
                )}
              </div>
            </div>

            <div className="settings-field">
              <label htmlFor="brand-color">Brand color</label>
              <div className="brand-color-row">
                <input
                  id="brand-color"
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : '#0057b8'}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="brand-color-picker"
                />
                <input
                  type="text"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  placeholder="#0057b8"
                  aria-label="Brand hex color"
                  className="settings-input settings-input-mono"
                  style={{ flex: 1 }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="settings-field">
          <label htmlFor="rule-notes">Rule names for the demo (optional)</label>
          <textarea
            id="rule-notes"
            rows={3}
            value={ruleNotes}
            onChange={(e) => setRuleNotes(e.target.value)}
            placeholder={'/business/business-checking = Q4 business accounts campaign\nboost: /support/ = Support content boost'}
            className="settings-input settings-input-mono"
          />
          <span className="settings-note">
            Pinned and boosted results are detected automatically and get a badge in search. Name their rules here
            so the tooltip says which rule placed them: one per line, &quot;URL or title fragment = Rule name&quot;.
            Start a line with <code>pin:</code> or <code>boost:</code> to badge a result the detection misses.
          </span>
        </div>

        <label className="settings-checkbox-row">
          <input
            type="checkbox"
            checked={showDebug}
            onChange={(e) => {
              const checked = e.target.checked;
              setShowDebug(checked);
              if (settings.sources.length > 0) {
                persist({ ...settings, showDebug: checked }, checked ? 'Debug info enabled.' : 'Debug info disabled.');
              }
            }}
          />
          <span>Show search debug info (latency, request params, facets, and raw response)</span>
        </label>

        <p className="settings-note">Saved in this browser only.</p>

        <div className="settings-actions">
          <button type="submit" className="btn-primary-dark">
            {editingId ? 'Update source' : 'Save settings'}
          </button>
          <button type="button" onClick={() => handleSave(true)} className="btn-outline">
            Save as new source
          </button>
          <button type="button" onClick={handleCopyShareLink} className="btn-outline">
            Copy share link
          </button>
          <button type="button" onClick={handleReset} className="btn-outline">
            Reset to defaults
          </button>
        </div>

        {statusMessage && (
          <p className="settings-status" role="status">
            {statusMessage}
          </p>
        )}
      </form>

      <hr className="settings-divider" />

      <details className="debug-panel" style={{ marginTop: '1.25rem' }}>
        <summary>Export / Import JSON</summary>
        <div className="feed-endpoint" style={{ marginTop: '0.75rem' }}>
          <div className="feed-endpoint-head">
            <span className="settings-note">
              Copy or download all saved sources as JSON, or paste / upload a .json file to import
            </span>
          </div>
          <div className="settings-actions">
            <button type="button" onClick={handleCopyJson} className="btn-outline">
              Copy JSON
            </button>
            <button type="button" onClick={handleDownloadJson} className="btn-outline">
              Download .json
            </button>
          </div>
          <textarea
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='Paste exported settings JSON here and click "Import JSON"...'
            rows={5}
            aria-label="Settings JSON"
            className="settings-input settings-input-mono"
            style={{ width: '100%', resize: 'vertical' }}
          />
          <div className="settings-actions">
            <button type="button" onClick={handleImportJson} className="btn-outline">
              Import JSON
            </button>
            <label className="btn-outline" style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>
              Upload .json file
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportJsonFile}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </div>
      </details>
    </div>
  );
}

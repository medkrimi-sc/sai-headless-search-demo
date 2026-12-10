'use client';

import { useEffect, useState } from 'react';
import { getActiveSearchSource } from '@/lib/search-settings';

export function BrandThemeSync() {
  useEffect(() => {
    function applyTheme() {
      const src = getActiveSearchSource();
      const color = src?.brandColor?.trim();
      if (color) {
        document.documentElement.style.setProperty('--brand-color', color);
      } else {
        document.documentElement.style.removeProperty('--brand-color');
      }
    }
    applyTheme();
    window.addEventListener('watts-search-settings-changed', applyTheme);
    window.addEventListener('storage', applyTheme);
    return () => {
      window.removeEventListener('watts-search-settings-changed', applyTheme);
      window.removeEventListener('storage', applyTheme);
    };
  }, []);

  return null;
}

export function BrandHeaderLogo() {
  const [logoUrl, setLogoUrl] = useState('');
  const [name, setName] = useState('');

  useEffect(() => {
    function sync() {
      const src = getActiveSearchSource();
      setLogoUrl(src?.logoUrl || '');
      setName(src?.name || '');
    }
    sync();
    window.addEventListener('watts-search-settings-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('watts-search-settings-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (!logoUrl) return null;

  return (
    <img
      src={logoUrl}
      alt={name ? `${name} logo` : 'Brand logo'}
      className="brand-header-logo"
    />
  );
}

export function BrandTitle({ fallback = 'SitecoreAI Search Sandbox' }: { fallback?: string }) {
  const [name, setName] = useState('');

  useEffect(() => {
    function sync() {
      const src = getActiveSearchSource();
      setName(src?.name?.trim() || '');
    }
    sync();
    window.addEventListener('watts-search-settings-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('watts-search-settings-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return <>{name || fallback}</>;
}

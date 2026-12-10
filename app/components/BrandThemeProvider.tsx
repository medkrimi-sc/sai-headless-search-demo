'use client';

import { useEffect, useState } from 'react';
import { getActiveSearchSource } from '@/lib/search-settings';

function computeComplementaryHighlight(hex: string): { bg: string; fg: string } | null {
  const m = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }

  // Complementary hue (180deg shift) with guaranteed high-contrast readable tint + dark ink
  const compHue = Math.round((h + 180) % 360);
  return {
    bg: `hsl(${compHue}, 90%, 88%)`,
    fg: `hsl(${compHue}, 75%, 24%)`,
  };
}

export function BrandThemeSync() {
  useEffect(() => {
    function applyTheme() {
      const src = getActiveSearchSource();
      const color = src?.brandColor?.trim();
      if (color) {
        document.documentElement.style.setProperty('--brand-color', color);
        const hl = computeComplementaryHighlight(color);
        if (hl) {
          document.documentElement.style.setProperty('--highlight-bg', hl.bg);
          document.documentElement.style.setProperty('--highlight-fg', hl.fg);
        }
      } else {
        document.documentElement.style.removeProperty('--brand-color');
        document.documentElement.style.removeProperty('--highlight-bg');
        document.documentElement.style.removeProperty('--highlight-fg');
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

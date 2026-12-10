'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getActiveSearchSource } from '@/lib/search-settings';

export default function SettingsIconLink() {
  const [activeName, setActiveName] = useState<string>('');

  useEffect(() => {
    function sync() {
      const src = getActiveSearchSource();
      setActiveName(src?.name || '');
    }
    sync();
    window.addEventListener('watts-search-settings-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('watts-search-settings-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <Link
      href="/settings/"
      className="settings-icon-link"
      title={activeName ? `Search settings (Active: ${activeName})` : 'Search settings'}
      aria-label="Search settings"
    >
      {activeName && <span className="settings-source-pill">{activeName}</span>}
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    </Link>
  );
}

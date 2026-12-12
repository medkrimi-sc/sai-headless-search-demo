import Link from 'next/link';
import SettingsIconLink from './SettingsIconLink';
import { BrandHeaderLogo, BrandTitle } from './BrandThemeProvider';

interface SiteHeaderProps {
  subtitle?: string;
}

export default function SiteHeader({ subtitle }: SiteHeaderProps) {
  return (
    <header className="site-header">
      <div className="site-header-top">
        <Link href="/" className="site-header-logo-link" aria-label="Home">
          <BrandHeaderLogo />
        </Link>
        <Link href="/" className="site-header-title-wrap">
          <h1 className="site-header-title">
            <BrandTitle fallback="SitecoreAI Search Sandbox" />
          </h1>
          {subtitle && <p className="subtitle">{subtitle}</p>}
        </Link>
      </div>
      <nav className="header-links" aria-label="Primary navigation">
        <Link href="/">Home</Link>
        <Link href="/search/">Search</Link>
        <SettingsIconLink />
        {/* Plain link: a full navigation so the server clears the session cookie */}
        <a href="/api/access/logout/" className="header-signout">
          Sign out
        </a>
      </nav>
    </header>
  );
}

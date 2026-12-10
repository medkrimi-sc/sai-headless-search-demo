import Link from 'next/link';
import SettingsIconLink from './SettingsIconLink';
import { BrandHeaderLogo, BrandTitle } from './BrandThemeProvider';

interface SiteHeaderProps {
  subtitle?: string;
}

export default function SiteHeader({ subtitle }: SiteHeaderProps) {
  return (
    <header className="site-header">
      <Link href="/" className="site-header-brand">
        <BrandHeaderLogo />
        <div className="site-header-title-wrap">
          <h1 className="site-header-title">
            <BrandTitle fallback="SitecoreAI Search Sandbox" />
          </h1>
          {subtitle && <p className="subtitle">{subtitle}</p>}
        </div>
      </Link>
      <nav className="header-links" aria-label="Primary navigation">
        <Link href="/">Home</Link>
        <Link href="/search/">Search</Link>
        <SettingsIconLink />
      </nav>
    </header>
  );
}

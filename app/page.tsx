import { getProducts } from '@/lib/products';
import CatalogBrowser, { type CatalogItemSummary } from './components/CatalogBrowser';
import SitecoreSearchBar from './components/SitecoreSearchBar';
import SiteHeader from './components/SiteHeader';

export default function HomePage() {
  const products = getProducts();

  // First-paint items only; filter options come from the SitecoreAI Search facets client-side.
  const initialItems: CatalogItemSummary[] = products.slice(0, 24).map((p) => ({
    slug: p.slug,
    partNumber: p.partNumber,
    name: p.name,
    brand: p.brand,
    topCategory: p.topCategory,
    category: p.category,
    modelNumber: p.modelNumber,
    listPriceUsd: p.listPriceUsd,
    thumbnail: p.imageUrl || p.thumbnail,
    attachmentCount: p.attachments.length,
  }));

  return (
    <main>
      <SiteHeader />

      {/* Hero banner with SitecoreAI search bar */}
      <section className="hero-banner" aria-label="Hero banner and search">
        <div className="hero-banner-content">
          <div className="anon-pill" aria-hidden="true" />
          <div className="anon-headline" aria-hidden="true" />
          <div className="anon-subline" aria-hidden="true" />
          <div className="hero-search-inner">
            <SitecoreSearchBar />
          </div>
        </div>
      </section>

      {/* Content block 1: two-column text + image (grey anonymised) */}
      <section className="anon-split-banner" aria-hidden="true">
        <div className="anon-split-text">
          <div className="anon-pill" />
          <div className="anon-bar anon-bar-lg" />
          <div className="anon-bar anon-bar-full" />
          <div className="anon-bar anon-bar-full" />
          <div className="anon-bar anon-bar-sm" />
          <div className="anon-cta" />
        </div>
        <div className="anon-split-media" />
      </section>

      {/* Content block 2: three-column features / services (grey anonymised) */}
      <section className="anon-section" aria-hidden="true">
        <div className="anon-card-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="anon-card">
              <div className="anon-card-media" />
              <div className="anon-bar anon-bar-lg" />
              <div className="anon-bar anon-bar-full" />
              <div className="anon-bar anon-bar-md" />
              <div className="anon-cta" />
            </div>
          ))}
        </div>
      </section>

      {/* Recommended content: dynamically titled & adapted to active SitecoreAI source */}
      <section className="home-catalog-section" aria-label="Recommended content">
        <CatalogBrowser initialItems={initialItems} initialTotal={products.length} />
      </section>
    </main>
  );
}

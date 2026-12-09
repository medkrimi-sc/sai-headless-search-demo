import { getBrands, getProducts, getTopCategories } from '@/lib/products';
import CatalogBrowser, { type CatalogItemSummary } from './components/CatalogBrowser';

export default function HomePage() {
  const products = getProducts();
  const brands = getBrands();
  const categories = getTopCategories();

  const initialItems: CatalogItemSummary[] = products.slice(0, 24).map((p) => ({
    slug: p.slug,
    partNumber: p.partNumber,
    name: p.name,
    brand: p.brand,
    topCategory: p.topCategory,
    category: p.category,
    modelNumber: p.modelNumber,
    listPriceUsd: p.listPriceUsd,
    thumbnail: p.thumbnail,
    attachmentCount: p.attachments.length,
  }));

  return (
    <main>
      <header className="site-header">
        <div>
          <h1>Watts Data Exchange Catalog</h1>
          <p className="subtitle">
            {products.length.toLocaleString('en-US')} products across {brands.length} brands and {categories.length} categories
          </p>
        </div>
        <div className="header-links">
          <a href="/api/products" target="_blank" rel="noreferrer">
            JSON API
          </a>
          <a href="/sitemap.xml" target="_blank" rel="noreferrer">
            Sitemap
          </a>
        </div>
      </header>
      <CatalogBrowser
        initialItems={initialItems}
        initialTotal={products.length}
        brands={brands}
        categories={categories}
      />
    </main>
  );
}

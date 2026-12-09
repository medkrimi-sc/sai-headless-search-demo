'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

export interface CatalogItemSummary {
  slug: string;
  partNumber: string;
  name: string;
  brand: string;
  topCategory: string;
  category: string;
  modelNumber: string;
  listPriceUsd: string;
  thumbnail: string;
  attachmentCount: number;
}

const PAGE_SIZE = 24;

export default function CatalogBrowser({
  initialItems,
  initialTotal,
  brands,
  categories,
}: {
  initialItems: CatalogItemSummary[];
  initialTotal: number;
  brands: string[];
  categories: string[];
}) {
  const [items, setItems] = useState<CatalogItemSummary[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [search, setSearch] = useState('');
  const [selectedBrand, setSelectedBrand] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('limit', String(PAGE_SIZE));
        params.set('offset', String((page - 1) * PAGE_SIZE));
        if (selectedBrand) params.set('brand', selectedBrand);
        if (selectedCategory) params.set('category', selectedCategory);
        if (search.trim()) params.set('q', search.trim());

        const res = await fetch(`/api/products?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        const mapped: CatalogItemSummary[] = (data.records || []).map((r: any) => ({
          slug: r.slug,
          partNumber: r.partNumber || '',
          name: r.name || '',
          brand: r.brand || '',
          topCategory: r.topCategory || '',
          category: r.category || '',
          modelNumber: r.modelNumber || '',
          listPriceUsd: r.listPriceUsd != null ? String(r.listPriceUsd) : '',
          thumbnail: r.imageUrl || '',
          attachmentCount: Array.isArray(r.attachments) ? r.attachments.length : 0,
        }));
        setItems(mapped);
        setTotal(data.total ?? mapped.length);
      } catch {
        // Ignore aborted requests
      } finally {
        setLoading(false);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, selectedBrand, selectedCategory, page]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function resetFilters() {
    setSearch('');
    setSelectedBrand('');
    setSelectedCategory('');
    setPage(1);
  }

  return (
    <div>
      <div className="filters">
        <input
          type="search"
          placeholder="Search part #, model, name..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="filter-input"
        />
        <select
          value={selectedBrand}
          onChange={(e) => {
            setSelectedBrand(e.target.value);
            setPage(1);
          }}
          className="filter-select"
          aria-label="Filter by brand"
        >
          <option value="">All Brands ({brands.length})</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select
          value={selectedCategory}
          onChange={(e) => {
            setSelectedCategory(e.target.value);
            setPage(1);
          }}
          className="filter-select"
          aria-label="Filter by category"
        >
          <option value="">All Categories ({categories.length})</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {(search || selectedBrand || selectedCategory) && (
          <button type="button" onClick={resetFilters} className="btn-secondary">
            Clear
          </button>
        )}
      </div>

      <p className="results-meta">
        {loading
          ? 'Loading...'
          : `Showing ${items.length} of ${total.toLocaleString('en-US')} products`}
      </p>

      <ul className="product-grid">
        {items.map((p) => (
          <li key={p.slug} className="product-card">
            <Link href={`/products/${p.slug}/`} className="product-card-link">
              <div className="product-thumb-wrap">
                {p.thumbnail ? (
                  <img src={p.thumbnail} alt={p.name} loading="lazy" className="product-thumb" />
                ) : (
                  <div className="product-thumb-placeholder">No Image</div>
                )}
              </div>
              <div className="product-card-body">
                <div className="product-badges">
                  <span className="badge badge-brand">{p.brand}</span>
                  <span className="badge badge-cat">{p.topCategory}</span>
                </div>
                <strong className="product-name">{p.name}</strong>
                <div className="product-meta">
                  <span>Part #{p.partNumber}</span>
                  {p.listPriceUsd && (
                    <span>
                      ${Number(p.listPriceUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
                {p.attachmentCount > 0 && (
                  <div className="product-docs-note">
                    {p.attachmentCount} document{p.attachmentCount > 1 ? 's' : ''} attached
                  </div>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="btn-secondary"
          >
            ← Prev
          </button>
          <span>
            Page {page} of {totalPages.toLocaleString('en-US')}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="btn-secondary"
          >
            Next →
          </button>
        </nav>
      )}
    </div>
  );
}

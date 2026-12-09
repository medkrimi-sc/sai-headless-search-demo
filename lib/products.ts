import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

export interface ProductAttachment {
  type: string;
  label: string;
  url: string;
}

export interface Product {
  slug: string;
  partNumber: string;
  name: string;
  title: string;
  brand: string;
  category: string;
  topCategory: string;
  categoryPath: string[];
  series: string;
  modelNumber: string;
  upc: string;
  listPriceUsd: string;
  newListPriceEffectiveDate: string;
  newListPriceUsd: string;
  shortDescription: string;
  tradeItemDescription: string;
  marketingDescription: string;
  features: string[];
  thumbnail: string;
  imageUrl: string;
  altImages: string[];
  videoUrl: string;
  attachments: ProductAttachment[];
  inletConnectionSize: string;
  outletConnectionSize: string;
  countryOfOrigin: string;
  eachPackageWeight: string;
  attributes: Record<string, string>;
}

let cachedProducts: Product[] | null = null;
let cachedBySlug: Map<string, Product> | null = null;
let cachedBrands: string[] | null = null;
let cachedTopCategories: string[] | null = null;

function loadProducts(): Product[] {
  if (cachedProducts) return cachedProducts;
  const gzPath = path.join(process.cwd(), 'data', 'products.json.gz');
  const raw = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
  cachedProducts = JSON.parse(raw) as Product[];
  cachedBySlug = new Map(cachedProducts.map((p) => [p.slug, p]));
  return cachedProducts;
}

export function getProducts(): Product[] {
  return loadProducts();
}

export function getProductBySlug(slug: string): Product | undefined {
  loadProducts();
  return cachedBySlug?.get(slug);
}

export function getBrands(): string[] {
  if (!cachedBrands) {
    cachedBrands = Array.from(new Set(loadProducts().map((p) => p.brand).filter(Boolean))).sort();
  }
  return cachedBrands;
}

export function getTopCategories(): string[] {
  if (!cachedTopCategories) {
    cachedTopCategories = Array.from(new Set(loadProducts().map((p) => p.topCategory).filter(Boolean))).sort();
  }
  return cachedTopCategories;
}

export function getAllAttributes(p: Product): Record<string, string> {
  const full: Record<string, string> = {};
  const add = (label: string, val?: string) => {
    if (val) full[label] = val;
  };
  add('Part Number', p.partNumber);
  add('Brand Name', p.brand);
  add('Category', p.category);
  add('Series', p.series);
  add('Model Number', p.modelNumber);
  add('UPC', p.upc);
  add('List Price USA Dollars', p.listPriceUsd);
  add('List Price New - USA Dollars', p.newListPriceUsd);
  add('New List Price Effective Date', p.newListPriceEffectiveDate);
  add('Inlet Connection Size', p.inletConnectionSize);
  add('Outlet Connection Size', p.outletConnectionSize);
  add('Each Package Weight', p.eachPackageWeight);
  add('Country Of Origin', p.countryOfOrigin);
  for (const [k, v] of Object.entries(p.attributes || {})) {
    if (v) full[k] = v;
  }
  return full;
}

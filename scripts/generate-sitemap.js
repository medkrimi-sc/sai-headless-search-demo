const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Base URL = production/root domain (not deployment-specific). See https://vercel.com/docs/projects/environment-variables/system-environment-variables
const custom = process.env.NEXT_PUBLIC_SITE_URL?.trim();
const productionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim(); // e.g. watts-shop.vercel.app (always the root domain)
const vercelUrl = process.env.VERCEL_URL?.trim(); // fallback: deployment URL
const port = process.env.PORT || 3000;
const normalize = (host) => `https://${host.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
const baseUrl =
  custom ||
  (productionUrl ? normalize(productionUrl) : null) ||
  (process.env.VERCEL && vercelUrl ? normalize(vercelUrl) : null) ||
  `http://localhost:${port}`;

const gzPath = path.join(process.cwd(), 'data', 'products.json.gz');
const products = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8'));
const lastmod = new Date().toISOString();

function buildSitemapXml(items) {
  const urls = [
    { loc: baseUrl + '/', priority: '1', changefreq: 'weekly' },
    ...items.map((p) => ({
      loc: `${baseUrl}/products/${p.slug}/`,
      priority: '0.8',
      changefreq: 'weekly',
    })),
  ];

  const urlEntries = urls
    .map(
      (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return {
    count: urls.length,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlEntries}
</urlset>
`,
  };
}

function sampleAcrossBrandsAndCategories(allProducts, maxCount) {
  // Group by (brand, topCategory); products are already sorted with images & attachments first
  const buckets = new Map();
  for (const p of allProducts) {
    const key = `${p.brand}|||${p.topCategory}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
  }

  const keys = Array.from(buckets.keys()).sort();
  const cursors = new Map(keys.map((k) => [k, 0]));
  const selected = [];

  // Round-robin across all (brand, topCategory) buckets until maxCount is reached
  while (selected.length < maxCount) {
    let added = false;
    for (const k of keys) {
      if (selected.length >= maxCount) break;
      const list = buckets.get(k);
      const idx = cursors.get(k);
      if (idx < list.length) {
        selected.push(list[idx]);
        cursors.set(k, idx + 1);
        added = true;
      }
    }
    if (!added) break;
  }

  return selected;
}

const publicDir = path.join(process.cwd(), 'public');
if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir, { recursive: true });

// 1. Default sitemap with ALL products
const full = buildSitemapXml(products);
fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), full.xml, 'utf8');
console.log(`Generated public/sitemap.xml (${full.count} URLs)`);

// 2. Sample sitemap with max 250 products across all brands and all categories
const sampleProducts = sampleAcrossBrandsAndCategories(products, 250);
const sampleBrands = new Set(sampleProducts.map((p) => p.brand)).size;
const sampleCats = new Set(sampleProducts.map((p) => p.topCategory)).size;
const sample = buildSitemapXml(sampleProducts);
fs.writeFileSync(path.join(publicDir, 'sitemap-sample.xml'), sample.xml, 'utf8');
console.log(
  `Generated public/sitemap-sample.xml (${sample.count} URLs: 1 home + ${sampleProducts.length} products across ${sampleBrands} brands & ${sampleCats} categories)`
);

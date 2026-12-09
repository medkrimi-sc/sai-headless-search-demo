/**
 * Canonical base URL for the site (used for og:url, sitemap, etc.).
 * Same logic as scripts/generate-sitemap.js.
 */
export function getBaseUrl(): string {
  const custom = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const productionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const vercelUrl = process.env.VERCEL_URL?.trim();
  const port = process.env.PORT || 3000;
  if (custom) return custom.replace(/\/$/, '');
  if (productionUrl) return `https://${productionUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  if (process.env.VERCEL && vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  return `http://localhost:${port}`;
}

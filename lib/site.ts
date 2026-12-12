/**
 * Canonical base URL of this app (used for metadataBase / og:url).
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

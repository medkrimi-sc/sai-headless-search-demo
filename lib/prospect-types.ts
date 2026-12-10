export const CONTENT_TYPES = [
  { value: 'all', label: 'All pages' },
  { value: 'products', label: 'Products' },
  { value: 'events', label: 'Events' },
  { value: 'blog', label: 'Blog / articles' },
  { value: 'news', label: 'News / press' },
] as const;

export type ProspectContentType = (typeof CONTENT_TYPES)[number]['value'];

export function isProspectContentType(value: string): value is ProspectContentType {
  return CONTENT_TYPES.some((t) => t.value === value);
}

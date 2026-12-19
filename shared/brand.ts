// The product name lives here only. legacySlugs lists earlier slugs whose stored keys,
// headers and formats are still accepted, so a rename only appends to it.
export const BRAND = {
  name: 'Keyfold',
  slug: 'keyfold',
  legacySlugs: ['nodewarden'],
} as const;

// Client-sent `X-<Brand>-<name>` header, read under the current or a legacy prefix
// (header names are case-insensitive, so the slug spelling works as-is).
export function readBrandHeader(headers: Headers, name: string): string | null {
  for (const slug of [BRAND.slug, ...BRAND.legacySlugs]) {
    const value = headers.get(`X-${slug}-${name}`);
    if (value !== null) return value;
  }
  return null;
}

import type { MetadataRoute } from 'next';

/** Public pages are indexable; the create form and the host-only edit page are per-user. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: ['/', '/e/'], disallow: ['/create', '/e/*/edit', '/admin'] },
  };
}

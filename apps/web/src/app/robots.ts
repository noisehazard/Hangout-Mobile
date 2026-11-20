import type { MetadataRoute } from 'next';

/** The browser app shell (/app) is per-user and has nothing worth indexing; the legal pages do. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/app' },
  };
}

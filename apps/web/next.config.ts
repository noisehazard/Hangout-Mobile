import { SOURCE_IMAGE_HOSTS } from '@hangout/shared';
import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@hangout/shared'],
  agentRules: false,
  images: {
    // Imported hangouts show their listing's share image through the image optimiser, so visitors
    // only ever load it from this site. Only the source sites' own image hosts are fetched.
    remotePatterns: SOURCE_IMAGE_HOSTS.map((hostname) => ({ protocol: 'https' as const, hostname, pathname: '/**' })),
    formats: ['image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 7,
  },
  async redirects() {
    // The old browser map shell lived at /app; Discover is the home page now.
    return [{ source: '/app', destination: '/', permanent: true }];
  },
};

export default config;

import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@hangout/shared'],
  agentRules: false,
  async redirects() {
    // The old browser map shell lived at /app; Discover is the home page now.
    return [{ source: '/app', destination: '/', permanent: true }];
  },
};

export default config;

import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@hangout/shared'],
  agentRules: false,
};

export default config;

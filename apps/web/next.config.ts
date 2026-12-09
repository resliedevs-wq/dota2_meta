import type { NextConfig } from 'next';
import path from 'node:path';

const config: NextConfig = {
  transpilePackages: ['@dm/db', '@dm/shared', '@dm/infographic'],
  output: 'standalone',
  // Monorepo: trace files from the repo root so workspace packages end up in the standalone build.
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  images: { unoptimized: true },
  // Fonts the infographic route reads at runtime.
  outputFileTracingIncludes: { '/heroes/[slug]/infographic': ['../../packages/infographic/fonts/*'] },
  async redirects() {
    return [{ source: '/big-names', destination: '/pros', permanent: true }];
  },
  async headers() {
    // Private site for friends: keep it out of search engines.
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }];
  },
};

export default config;

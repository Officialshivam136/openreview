import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@openreview/shared'],
  reactStrictMode: true,
};

export default nextConfig;

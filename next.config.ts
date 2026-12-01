import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  experimental: {
    optimizePackageImports: ['@hugeicons/core-free-icons', 'lucide-react']
  }
};

export default nextConfig;

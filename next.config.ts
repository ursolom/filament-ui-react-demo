import type { NextConfig } from 'next';
/** Go-only backend: experimental route.go single catch-all under app/api. */
const nextConfig: NextConfig = {
  output: 'standalone',
  experimental: { goRoutes: true },
  transpilePackages: ['filament-ui-react'],
};
export default nextConfig;

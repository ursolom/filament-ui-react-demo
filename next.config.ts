import type { NextConfig } from 'next';

/**
 * Content-Security-Policy, enforcing.
 *
 * Next.js (App Router) and the pre-paint theme script in
 * app/layout.tsx rely on inline scripts, and the package applies
 * inline styles, so script-src/style-src keep 'unsafe-inline'
 * rather than a nonce pipeline this demo does not have. The
 * policy still pins every other source: no framing
 * (frame-ancestors 'none'), no plugins (object-src 'none'), no
 * <base> hijack (base-uri 'self'), forms only to self, and
 * network/image/media egress only to self plus the hosts the
 * demo actually uses — Cloudinary (signed direct uploads to
 * api.cloudinary.com, delivery from res.cloudinary.com) and the
 * picsum seed images (picsum.photos redirects to
 * fastly.picsum.photos). Fonts are self-hosted.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://res.cloudinary.com https://picsum.photos https://fastly.picsum.photos",
  "media-src 'self' blob: https://res.cloudinary.com",
  "font-src 'self' data:",
  "connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains',
  },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: [
      'accelerometer=()',
      'camera=()',
      'geolocation=()',
      'gyroscope=()',
      'magnetometer=()',
      'microphone=()',
      'payment=()',
      'usb=()',
    ].join(', '),
  },
];

/** Go-only backend: experimental route.go single catch-all under app/api. */
const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  experimental: { goRoutes: true },
  transpilePackages: ['filament-ui-react'],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};
export default nextConfig;

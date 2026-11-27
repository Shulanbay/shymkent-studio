const { baseHeaders, buildCsp, privateHeaders } = require('./security-headers');

const path = require('node:path');

const siteUrl = process.env.AUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || '';

// Mirrors lib/analytics/config.ts → cspGroups (next.config.js cannot import TypeScript).
function analyticsCspGroups(env = process.env) {
  const has = (k) => Boolean(env[k] && env[k].trim());
  return {
    google: has('NEXT_PUBLIC_GTM_ID') || has('NEXT_PUBLIC_GA4_MEASUREMENT_ID') || has('NEXT_PUBLIC_GOOGLE_ADS_ID'),
    meta: has('NEXT_PUBLIC_META_PIXEL_ID'),
    tiktok: has('NEXT_PUBLIC_TIKTOK_PIXEL_ID'),
    reddit: has('NEXT_PUBLIC_REDDIT_PIXEL_ID'),
    pinterest: has('NEXT_PUBLIC_PINTEREST_TAG_ID'),
    x: has('NEXT_PUBLIC_X_PIXEL_ID'),
  };
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Allows a verification build next to a running `next dev` (which owns .next).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Docker image: `NEXT_OUTPUT=standalone npm run build` produces a self-contained server.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' } : {}),
  images: {
    // Only local images (public/) are optimised; the optimiser is not an open proxy.
    remotePatterns: [],
    formats: ['image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  poweredByHeader: false,
  // The parent folder has its own lockfile; trace dependencies from this project only.
  outputFileTracingRoot: path.join(__dirname),
  // Native Argon2 bindings must be loaded by Node at runtime, not bundled.
  serverExternalPackages: ['@node-rs/argon2'],
  async headers() {
    const opts = { isProd: process.env.NODE_ENV === 'production', https: siteUrl.startsWith('https://'), analytics: analyticsCspGroups() };
    // Pages of the public site get their CSP from middleware.ts (it knows the pixels and
    // domains configured in the CRM). Everything else gets a fixed CSP here.
    const csp = [{ key: 'Content-Security-Policy', value: buildCsp(opts) }];
    return [
      { source: '/:path*', headers: baseHeaders(opts) },
      { source: '/admin', headers: csp },
      { source: '/admin/:path*', headers: csp },
      { source: '/api/:path*', headers: csp },
      { source: '/_next/:path*', headers: csp },
      // CRM and private APIs: never indexed, never cached by browsers or CDNs.
      { source: '/admin', headers: privateHeaders },
      { source: '/admin/:path*', headers: privateHeaders },
      { source: '/api/admin/:path*', headers: privateHeaders },
      { source: '/api/auth/:path*', headers: privateHeaders },
      { source: '/api/cron/:path*', headers: privateHeaders },
      { source: '/api/bookings', headers: privateHeaders },
      { source: '/api/tours', headers: privateHeaders },
      { source: '/api/analytics/:path*', headers: privateHeaders },
      { source: '/api/pay/:path*', headers: privateHeaders },
      { source: '/api/payments/:path*', headers: privateHeaders },
      { source: '/pay/:path*', headers: privateHeaders },
      { source: '/api/health', headers: privateHeaders },
      { source: '/api/ready', headers: privateHeaders },
    ];
  },
};

module.exports = nextConfig;

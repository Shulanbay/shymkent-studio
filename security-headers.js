// Security headers for all responses. CommonJS so next.config.js and tests can share it.

// Hosts each analytics / advertising vendor needs, allowed only when that
// vendor is configured (lib/analytics/config.ts → cspGroups). Google's list
// follows its CSP guide for GA4 + Google Ads; the others are the pixel hosts.
const ANALYTICS_HOSTS = {
  google: {
    script: ['https://*.googletagmanager.com', 'https://www.googleadservices.com', 'https://googleads.g.doubleclick.net'],
    img: ['https://*.google-analytics.com', 'https://*.googletagmanager.com', 'https://*.g.doubleclick.net', 'https://*.google.com', 'https://*.google.kz'],
    connect: [
      'https://*.google-analytics.com',
      'https://*.analytics.google.com',
      'https://*.googletagmanager.com',
      'https://*.g.doubleclick.net',
      'https://*.google.com',
      'https://*.google.kz',
      'https://pagead2.googlesyndication.com',
    ],
    frame: ['https://*.googletagmanager.com', 'https://td.doubleclick.net'],
  },
  meta: {
    script: ['https://connect.facebook.net'],
    img: ['https://www.facebook.com'],
    connect: ['https://www.facebook.com', 'https://connect.facebook.net'],
    frame: [],
  },
  tiktok: {
    script: ['https://analytics.tiktok.com'],
    img: ['https://analytics.tiktok.com'],
    connect: ['https://analytics.tiktok.com', 'https://*.tiktok.com', 'https://*.tiktokw.us'],
    frame: [],
  },
  reddit: {
    script: ['https://www.redditstatic.com'],
    img: ['https://alb.reddit.com'],
    connect: ['https://alb.reddit.com', 'https://pixel-config.reddit.com', 'https://conversions-config.reddit.com'],
    frame: [],
  },
  pinterest: {
    script: ['https://s.pinimg.com'],
    img: ['https://ct.pinterest.com', 'https://s.pinimg.com'],
    connect: ['https://ct.pinterest.com', 'https://*.pinterest.com'],
    frame: [],
  },
  x: {
    script: ['https://static.ads-twitter.com'],
    img: ['https://analytics.twitter.com', 'https://t.co', 'https://ads-twitter.com'],
    connect: ['https://analytics.twitter.com', 'https://ads-twitter.com', 'https://ads-api.x.com', 'https://t.co'],
    frame: [],
  },
};

const HOST_RE = /^(https:\/\/)?(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/i;

/**
 * Content-Security-Policy. `analytics` switches on the hosts of configured
 * vendors; `extraHosts` (domains entered by the marketer in the CRM for custom
 * snippets) are allowed for scripts, requests, images and frames.
 * @param {{ isProd: boolean; https: boolean; analytics?: Partial<Record<keyof typeof ANALYTICS_HOSTS, boolean>>; extraHosts?: string[] }} opts
 * @returns {string}
 */
function buildCsp({ isProd, https, analytics = {}, extraHosts = [] }) {
  const extra = { script: [], img: [], connect: [], frame: [] };
  for (const [group, on] of Object.entries(analytics)) {
    if (!on || !ANALYTICS_HOSTS[group]) continue;
    for (const kind of Object.keys(extra)) extra[kind].push(...ANALYTICS_HOSTS[group][kind]);
  }
  for (const raw of extraHosts) {
    const host = String(raw).trim().toLowerCase();
    if (!HOST_RE.test(host)) continue;
    const src = host.startsWith('https://') ? host : `https://${host}`;
    for (const kind of Object.keys(extra)) extra[kind].push(src);
  }
  const add = (kind) => (extra[kind].length ? ` ${[...new Set(extra[kind])].join(' ')}` : '');
  const csp = [
    "default-src 'self'",
    // Next.js injects inline bootstrap scripts; 'unsafe-eval' is needed only by the dev server (HMR).
    // Halyk ePay: the payment page script (/pay), production and test hosts.
    `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"} https://epay.homebank.kz https://test-epay.epayment.kz${add('script')}`,
    // Fonts are self-hosted by next/font; inline styles come from React/Next.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    // YouTube preview thumbnails of the portfolio videos.
    `img-src 'self' data: blob: https://i.ytimg.com${add('img')}`,
    "media-src 'self'",
    // Portfolio videos load (click-to-play) from the privacy-enhanced YouTube domain.
    `frame-src https://www.youtube-nocookie.com https://www.youtube.com${add('frame')}`,
    `connect-src 'self'${isProd ? '' : ' ws: wss:'}${add('connect')}`,
    "frame-ancestors 'none'",
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    "base-uri 'self'",
    "object-src 'none'",
    ...(isProd && https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  return csp;
}

/** Headers for every response except the Content-Security-Policy. */
function baseHeaders({ isProd, https }) {
  return [
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
    ...(isProd && https ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
  ];
}

/**
 * All security headers including the CSP (CRM, APIs, tests). Public pages get
 * their CSP from the middleware, which knows the vendors configured in the CRM.
 * @param {{ isProd: boolean; https: boolean; analytics?: Partial<Record<keyof typeof ANALYTICS_HOSTS, boolean>>; extraHosts?: string[] }} opts
 */
function securityHeaders(opts) {
  return [{ key: 'Content-Security-Policy', value: buildCsp(opts) }, ...baseHeaders(opts)];
}

const privateHeaders = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'no-store, max-age=0' },
];

module.exports = { securityHeaders, baseHeaders, buildCsp, privateHeaders, ANALYTICS_HOSTS };

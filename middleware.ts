import { NextResponse, type NextRequest } from 'next/server';
import { LOGIN_PATH, SECURE_SESSION_COOKIE, SESSION_COOKIE } from '@/lib/auth/constants';
import { LOCALE_COOKIE, NOT_FOUND_PAGE, isKnownPublicPath, splitLocale } from '@/lib/i18n';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { buildCsp } from './security-headers';

// 1. Every request gets a correlation id (X-Request-Id), passed to the server
//    code and returned in the response, so a visitor's error can be matched
//    with a server log line.
// 2. Languages of the public site: Russian keeps the unprefixed URLs and is
//    served by app/[lang] with lang=ru (an internal rewrite, the address does
//    not change); Kazakh lives under /kk. /ru/... redirects to the unprefixed
//    URL so every page has exactly one Russian address. A visitor who chose
//    Kazakh (cookie) and opens an unprefixed page is sent to its /kk version;
//    crawlers carry no cookie and always get the Russian page.
// 3. First line of defence for the CRM: visitors without a session cookie are
//    redirected away from /admin. Cookie validity, expiry, user status and role
//    are verified on the server by every admin page, action and API handler
//    (lib/auth/session.ts), because middleware runs on the Edge without DB access.

const REQUEST_ID = 'x-request-id';

// 4. Runtime config from the CRM (published landing pages, pixels and extra
//    domains for the CSP), read from /api/public/site-config and kept for 15 s
//    per Edge instance (served stale while it refreshes). Without it the site
//    still works: environment pixels only, no landing pages.
interface RuntimeConfig {
  landings: { slug: string; locale: 'ru' | 'kk' }[];
  vendors: Record<string, boolean>;
  cspHosts: string[];
}
const RUNTIME_TTL_MS = 15_000;
let runtime: { at: number; value: RuntimeConfig | null; pending: Promise<void> | null } = { at: 0, value: null, pending: null };

async function loadRuntime(origin: string) {
  try {
    const res = await fetch(`${origin}/api/public/site-config`, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
    if (res.ok) runtime = { at: Date.now(), value: (await res.json()) as RuntimeConfig, pending: null };
    else runtime = { ...runtime, at: Date.now() - RUNTIME_TTL_MS + 10_000, pending: null };
  } catch {
    runtime = { ...runtime, at: Date.now() - RUNTIME_TTL_MS + 10_000, pending: null };
  }
}

async function getRuntime(origin: string): Promise<RuntimeConfig | null> {
  if (Date.now() - runtime.at < RUNTIME_TTL_MS) return runtime.value;
  if (runtime.value) {
    runtime.pending ??= loadRuntime(origin);
    return runtime.value;
  }
  runtime.pending ??= loadRuntime(origin);
  await runtime.pending;
  return runtime.value;
}

// A just-published landing page must open at once: on an unknown address the list is
// re-read, at most once per 5 s per instance (random addresses cannot flood the API).
let lastMissRefresh = 0;
async function refreshOnMiss(origin: string): Promise<RuntimeConfig | null> {
  if (Date.now() - lastMissRefresh < 5_000) return runtime.value;
  lastMissRefresh = Date.now();
  runtime.pending ??= loadRuntime(origin);
  await runtime.pending;
  return runtime.value;
}

const envVendors = () => ({
  google: Boolean(process.env.NEXT_PUBLIC_GTM_ID || process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || process.env.NEXT_PUBLIC_GOOGLE_ADS_ID),
  meta: Boolean(process.env.NEXT_PUBLIC_META_PIXEL_ID),
  tiktok: Boolean(process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID),
  reddit: Boolean(process.env.NEXT_PUBLIC_REDDIT_PIXEL_ID),
  pinterest: Boolean(process.env.NEXT_PUBLIC_PINTEREST_TAG_ID),
  x: Boolean(process.env.NEXT_PUBLIC_X_PIXEL_ID),
});

function publicCsp(config: RuntimeConfig | null): string {
  const site = process.env.AUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || '';
  return buildCsp({
    isProd: process.env.NODE_ENV === 'production',
    https: site.startsWith('https://'),
    analytics: { ...envVendors(), ...(config?.vendors ?? {}) },
    extraHosts: config?.cspHosts ?? [],
  });
}

const LANDING_SLUG = /^\/([a-z0-9][a-z0-9-]{1,59})\/?$/;

function requestId(request: NextRequest): string {
  const incoming = request.headers.get(REQUEST_ID);
  return incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
}

/** Pages of the public site (not the CRM, APIs, build assets or files with an extension). */
function isPublicPage(pathname: string) {
  if (/^\/(admin|api|_next|images|videos|translations)(\/|$)/.test(pathname)) return false;
  return !/\.[a-z0-9]+$/i.test(pathname);
}

/** Files the app really serves at the root; anything else with an extension (/.env, /wp-login.php, /backup.zip) is a 404. */
const ROOT_FILES = /^\/(robots\.txt|sitemap\.xml)$/;

function isUnknownFile(pathname: string) {
  if (/^\/(api|_next|admin|images|videos|translations)(\/|$)/.test(pathname)) return false;
  return /\.[a-z0-9]+$/i.test(pathname) && !ROOT_FILES.test(pathname);
}

function isPrivatePath(pathname: string) {
  return pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin') || pathname.startsWith('/api/auth/');
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const id = requestId(request);

  // Scanners probe /.env, /config.php, /backup.sql…: answer with a plain 404 instead of rendering a page with 200.
  if (isUnknownFile(pathname)) {
    return withId(new NextResponse('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }), id);
  }

  if (isPrivatePath(pathname)) {
    const hasSessionCookie = request.cookies.has(SESSION_COOKIE) || request.cookies.has(SECURE_SESSION_COOKIE);
    // The sign-in page and the email-link page (/admin/login/verify) are reachable without a session.
    const isLoginPage = pathname === LOGIN_PATH || pathname.startsWith(`${LOGIN_PATH}/`);
    if (!hasSessionCookie && !isLoginPage) {
      let response: NextResponse;
      if (pathname.startsWith('/api/admin')) {
        response = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      } else if (pathname.startsWith('/api/auth/')) {
        // OAuth setup endpoints are opened by the browser, so send them to login too.
        response = NextResponse.redirect(new URL(LOGIN_PATH, request.url));
      } else {
        const url = new URL(LOGIN_PATH, request.url);
        const next = `${pathname}${search}`;
        if (next !== '/admin') url.searchParams.set('next', next);
        response = NextResponse.redirect(url);
      }
      response.headers.set(REQUEST_ID, id);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }
  }

  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID, id);

  if (isPublicPage(pathname)) {
    if (pathname === '/ru' || pathname.startsWith('/ru/')) {
      const url = request.nextUrl.clone();
      url.pathname = pathname.slice(3) || '/';
      return withId(NextResponse.redirect(url, 308), id);
    }
    const config = await getRuntime(request.nextUrl.origin);
    const csp = publicCsp(config);
    const withCsp = (response: NextResponse) => {
      response.headers.set('Content-Security-Policy', csp);
      return withId(response, id);
    };
    const { locale, path } = splitLocale(pathname);
    if (!isKnownPublicPath(path)) {
      // Landing pages built in the CRM: /<slug> (Russian) and /kk/<slug> (Kazakh). They open
      // exactly as linked in the ads (no language redirect).
      const slug = LANDING_SLUG.exec(path)?.[1];
      const isLanding = (c: RuntimeConfig | null) => Boolean(slug && c?.landings.some((l) => l.slug === slug && l.locale === locale));
      if (slug && (isLanding(config) || isLanding(await refreshOnMiss(request.nextUrl.origin)))) {
        const url = request.nextUrl.clone();
        url.pathname = `/${locale}/lp/${slug}`;
        return withCsp(NextResponse.rewrite(url, { request: { headers } }));
      }
      // Unknown addresses get the site's 404 page in their language, rendered on the server.
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}${NOT_FOUND_PAGE}`;
      url.search = '';
      return withCsp(NextResponse.rewrite(url, { request: { headers }, status: 404 }));
    }
    if (pathname !== '/kk' && !pathname.startsWith('/kk/')) {
      if (request.cookies.get(LOCALE_COOKIE)?.value === 'kk' && request.method === 'GET') {
        const url = request.nextUrl.clone();
        url.pathname = pathname === '/' ? '/kk' : `/kk${pathname}`;
        return withId(NextResponse.redirect(url, 307), id);
      }
      const url = request.nextUrl.clone();
      url.pathname = pathname === '/' ? '/ru' : `/ru${pathname}`;
      return withCsp(NextResponse.rewrite(url, { request: { headers } }));
    }
    return withCsp(NextResponse.next({ request: { headers } }));
  }

  const response = NextResponse.next({ request: { headers } });
  response.headers.set(REQUEST_ID, id);
  if (isPrivatePath(pathname)) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
}

export const config = {
  // Everything except build assets and static files.
  matcher: ['/((?!_next/static|_next/image|images/|videos/|icon.svg|opengraph-image).*)'],
};

function withId(response: NextResponse, id: string) {
  response.headers.set(REQUEST_ID, id);
  return response;
}

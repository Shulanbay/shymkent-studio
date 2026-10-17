import { NextResponse, type NextRequest } from 'next/server';
import { LOGIN_PATH, SECURE_SESSION_COOKIE, SESSION_COOKIE } from '@/lib/auth/constants';
import { LOCALE_COOKIE, NOT_FOUND_PAGE, isKnownPublicPath, splitLocale } from '@/lib/i18n';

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

function requestId(request: NextRequest): string {
  const incoming = request.headers.get(REQUEST_ID);
  return incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
}

/** Pages of the public site (not the CRM, APIs, build assets or files with an extension). */
function isPublicPage(pathname: string) {
  if (/^\/(admin|api|_next|images|videos|translations)(\/|$)/.test(pathname)) return false;
  return !/\.[a-z0-9]+$/i.test(pathname);
}

function isPrivatePath(pathname: string) {
  return pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin') || pathname.startsWith('/api/auth/');
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const id = requestId(request);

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
    // Unknown addresses get the site's 404 page in their language, rendered on the server.
    const { locale, path } = splitLocale(pathname);
    if (!isKnownPublicPath(path)) {
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}${NOT_FOUND_PAGE}`;
      url.search = '';
      return withId(NextResponse.rewrite(url, { request: { headers }, status: 404 }), id);
    }
    if (pathname !== '/kk' && !pathname.startsWith('/kk/')) {
      if (request.cookies.get(LOCALE_COOKIE)?.value === 'kk' && request.method === 'GET') {
        const url = request.nextUrl.clone();
        url.pathname = pathname === '/' ? '/kk' : `/kk${pathname}`;
        return withId(NextResponse.redirect(url, 307), id);
      }
      const url = request.nextUrl.clone();
      url.pathname = pathname === '/' ? '/ru' : `/ru${pathname}`;
      return withId(NextResponse.rewrite(url, { request: { headers } }), id);
    }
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
  matcher: ['/((?!_next/static|_next/image|images/|videos/|favicon.ico|icon.svg|opengraph-image).*)'],
};

function withId(response: NextResponse, id: string) {
  response.headers.set(REQUEST_ID, id);
  return response;
}

import { vi } from 'vitest';

// A minimal fake browser (no jsdom) for the analytics layer: cookies, storage,
// location, fetch / sendBeacon and script injection are recorded.

export type Store = Map<string, string>;
function storage(map: Store) {
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  };
}

export interface FakeBrowser {
  scripts: string[];
  beacons: string[];
  fetches: { url: string; body: string }[];
  jar: Map<string, string>;
  local: Store;
  session: Store;
  reloads: number;
}

/** Pass the stores (and cookie jar) of an earlier fake browser to simulate a reload / a later visit. */
export function installBrowser(url: string, referrer = '', keep: Partial<Pick<FakeBrowser, 'local' | 'session' | 'jar'>> = {}): FakeBrowser {
  const fake: FakeBrowser = { scripts: [], beacons: [], fetches: [], jar: keep.jar ?? new Map(), local: keep.local ?? new Map(), session: keep.session ?? new Map(), reloads: 0 };
  const u = new URL(url);
  const head = { appendChild: (el: { src?: string; id?: string }) => (fake.scripts.push(el.src ?? ''), el) };
  const created: Record<string, unknown> = {};
  const document = {
    title: 'SHYMKENT STUDIO',
    referrer,
    head,
    visibilityState: 'visible',
    documentElement: { scrollHeight: 2000 },
    get cookie() {
      return [...fake.jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(value: string) {
      const [pair, ...attrs] = value.split(';');
      const [name, ...rest] = pair.split('=');
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim()))) fake.jar.delete(name.trim());
      else fake.jar.set(name.trim(), rest.join('='));
    },
    getElementById: (id: string) => created[id] ?? null,
    createElement: () => ({}),
  };
  const location = { href: u.href, hostname: u.hostname, pathname: u.pathname, search: u.search, protocol: u.protocol, origin: u.origin, reload: () => void fake.reloads++ };
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', document);
  vi.stubGlobal('location', location);
  vi.stubGlobal('localStorage', storage(fake.local));
  vi.stubGlobal('sessionStorage', storage(fake.session));
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Test', sendBeacon: (_u: string, b: Blob) => (void b.text().then((t) => fake.beacons.push(t)), true) });
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('addEventListener', () => undefined);
  vi.stubGlobal('fetch', async (u: string, init: { body: string }) => {
    fake.fetches.push({ url: u, body: init.body });
    return new Response(null, { status: 204 });
  });
  delete (globalThis as Record<string, unknown>).dataLayer;
  delete (globalThis as Record<string, unknown>).gtag;
  delete (globalThis as Record<string, unknown>).fbq;
  delete (globalThis as Record<string, unknown>)._fbq;
  return fake;
}

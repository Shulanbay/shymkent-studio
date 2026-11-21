'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { initAnalytics, pageView, track } from '@/lib/analytics/client';
import type { PublicAnalyticsConfig } from '@/lib/analytics/config';
import type { AnalyticsEventName } from '@/lib/analytics/events';
import { ConsentBanner } from './ConsentBanner';

// Site-wide automatic tracking, so pages and sections need no analytics code:
//   - page_view once per route (client-side navigation included);
//   - scroll_depth 25 / 50 / 75 / 90 % once per page;
//   - view_section for [data-analytics-section] (half visible), view_service /
//     view_package for [data-analytics-view] items;
//   - clicks: phone, email, WhatsApp, Instagram, map, "book" links, and any
//     element with data-analytics-click="<event name>".

const SCROLL_MARKS = [25, 50, 75, 90];

function locationOf(el: Element): string {
  const section = el.closest('[data-analytics-section]')?.getAttribute('data-analytics-section');
  if (section) return section;
  if (el.closest('header')) return 'header';
  if (el.closest('footer')) return 'footer';
  if (el.closest('[role="dialog"], dialog')) return 'dialog';
  return 'page';
}

function clickEventFor(a: HTMLAnchorElement): { name: AnalyticsEventName; params: Record<string, unknown> } | null {
  const href = a.getAttribute('href') ?? '';
  if (href.startsWith('tel:')) return { name: 'click_phone', params: { button_name: 'phone' } };
  if (href.startsWith('mailto:')) return { name: 'click_email', params: { button_name: 'email' } };
  let url: URL;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'wa.me' || host === 'api.whatsapp.com' || url.protocol === 'whatsapp:') return { name: 'click_whatsapp', params: { button_name: 'whatsapp', link_domain: host } };
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) return { name: 'click_instagram', params: { button_name: 'instagram', link_domain: host } };
  if (/(^|\.)maps\.google\.|^maps\.app\.goo\.gl$|^goo\.gl$|(^|\.)2gis\.|(^|\.)yandex\.[a-z]+$/.test(host) || (host.startsWith('google.') && url.pathname.startsWith('/maps')))
    return { name: 'click_map', params: { button_name: 'map', link_domain: host } };
  if (url.origin === location.origin && /^\/(kk\/)?book\/?$/.test(url.pathname)) {
    const pkg = url.searchParams.get('service');
    const room = url.searchParams.get('room');
    return { name: 'click_book_now', params: { button_name: a.textContent?.trim() || 'book', ...(pkg ? { package_id: pkg } : {}), ...(room ? { service_id: room } : {}) } };
  }
  return null;
}

function onClick(event: MouseEvent) {
  const target = event.target as Element | null;
  const el = target?.closest?.('a, button, [data-analytics-click]');
  if (!el) return;
  const explicit = el.getAttribute('data-analytics-click');
  const location_ = locationOf(el);
  if (explicit) {
    const params: Record<string, unknown> = { button_name: el.getAttribute('data-analytics-name') ?? el.textContent?.trim(), button_location: location_ };
    for (const key of ['package_id', 'package_name', 'service_id', 'service_name']) {
      const v = el.getAttribute(`data-analytics-${key.replace('_', '-')}`);
      if (v) params[key] = v;
    }
    track(explicit as AnalyticsEventName, params);
  }
  if (el instanceof HTMLAnchorElement) {
    const mapped = clickEventFor(el);
    if (mapped && mapped.name !== explicit) track(mapped.name, { ...mapped.params, button_location: location_ });
  }
}

function observeViews(): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        // Half of the element, or half of the screen for elements taller than two screens.
        const seen = entry.isIntersecting && (entry.intersectionRatio >= 0.5 || entry.intersectionRect.height >= window.innerHeight * 0.5);
        if (!seen) continue;
        const el = entry.target;
        io.unobserve(el);
        const section = el.getAttribute('data-analytics-section');
        if (section) track('view_section', { section_name: section }, { once: section });
        const kind = el.getAttribute('data-analytics-view');
        const id = el.getAttribute('data-analytics-id');
        if (kind && id) {
          const name = el.getAttribute('data-analytics-label') ?? undefined;
          if (kind === 'package') track('view_package', { package_id: id, package_name: name, section_name: locationOf(el) }, { once: `package:${id}` });
          else track('view_service', { service_id: id, service_name: name, section_name: locationOf(el) }, { once: `service:${id}` });
        }
      }
    },
    { threshold: [0, 0.1, 0.25, 0.5] },
  );
  const scan = () => document.querySelectorAll('[data-analytics-section], [data-analytics-view]').forEach((el) => io.observe(el));
  scan();
  const later = setTimeout(scan, 1500);
  return () => {
    clearTimeout(later);
    io.disconnect();
  };
}

function observeScroll(): () => void {
  const sent = new Set<number>();
  let frame = 0;
  const check = () => {
    frame = 0;
    const doc = document.documentElement;
    const scrollable = doc.scrollHeight - window.innerHeight;
    if (scrollable < 200) return;
    const percent = ((window.scrollY + window.innerHeight) / doc.scrollHeight) * 100;
    for (const mark of SCROLL_MARKS) {
      if (percent >= mark && !sent.has(mark)) {
        sent.add(mark);
        track('scroll_depth', { percent_scrolled: mark }, { once: `scroll:${mark}` });
      }
    }
  };
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(check);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    window.removeEventListener('scroll', onScroll);
    if (frame) cancelAnimationFrame(frame);
  };
}

export function AnalyticsProvider({ config, locale }: { config: PublicAnalyticsConfig; locale: string }) {
  const pathname = usePathname();

  useEffect(() => {
    initAnalytics(config, locale);
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [config, locale]);

  useEffect(() => {
    // React 19 has already put the new page's <title> in place when effects run.
    pageView(`${location.pathname}${location.search}`);
    const stopViews = observeViews();
    const stopScroll = observeScroll();
    return () => {
      stopViews();
      stopScroll();
    };
  }, [pathname]);

  return <ConsentBanner />;
}

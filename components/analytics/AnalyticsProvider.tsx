'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { flush, initAnalytics, pageView, registerSnippets, track } from '@/lib/analytics/client';
import type { TrackingSnippet } from '@/lib/marketing/tracking';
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

/** What a CTA-like element is: buttons and links styled as buttons, contact links, booking links, tagged elements. */
const CTA_SELECTOR = '[data-analytics-click], [data-analytics-id], a.btn-primary, a.btn-secondary, button.btn-primary, button.btn-secondary, a[href^="tel:"], a[href^="mailto:"], a[href*="wa.me/"], a[href*="t.me/"], a[href*="instagram.com"], a[href$="/book"], a[href*="/book?"]';

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-zа-яёәғқңөұүһі0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/**
 * Stable id of a button for CTR reports: data-analytics-id if set (landing
 * pages and important CTAs), otherwise "<section>.<kind or text>". Contact
 * links use their kind (never the phone number or email as text).
 */
export function buttonIdOf(el: Element): string {
  const explicit = el.getAttribute('data-analytics-id');
  if (explicit && !el.hasAttribute('data-analytics-view')) return explicit.slice(0, 64);
  const href = el.getAttribute('href') ?? '';
  let kind = '';
  if (href.startsWith('tel:')) kind = 'phone';
  else if (href.startsWith('mailto:')) kind = 'email';
  else if (/wa\.me|whatsapp/.test(href)) kind = 'whatsapp';
  else if (/t\.me\//.test(href)) kind = 'telegram';
  else if (/instagram\.com/.test(href)) kind = 'instagram';
  else kind = slugify(el.getAttribute('aria-label') ?? el.textContent ?? '') || 'button';
  return `${locationOf(el)}.${kind}`.slice(0, 64);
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
  if (host === 't.me' || host === 'telegram.me') return { name: 'click_telegram', params: { button_name: 'telegram', link_domain: host } };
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
  const buttonId = el.matches(CTA_SELECTOR) ? buttonIdOf(el) : undefined;
  if (explicit) {
    const params: Record<string, unknown> = { button_id: buttonId, button_name: el.getAttribute('data-analytics-name') ?? el.textContent?.trim(), button_location: location_ };
    for (const key of ['package_id', 'package_name', 'service_id', 'service_name']) {
      const v = el.getAttribute(`data-analytics-${key.replace('_', '-')}`);
      if (v) params[key] = v;
    }
    track(explicit as AnalyticsEventName, params);
  }
  if (el instanceof HTMLAnchorElement) {
    const mapped = clickEventFor(el);
    // One click = one event with button_id (the explicit one if the element has it), so CTR is not doubled.
    if (mapped && mapped.name !== explicit) track(mapped.name, { ...mapped.params, ...(explicit ? {} : { button_id: buttonId }), button_location: location_ });
    // Any other CTA-like link still counts for the button report.
    if (!mapped && !explicit && buttonId) track('click_cta', { button_id: buttonId, button_name: el.textContent?.trim(), button_location: location_ });
  } else if (!explicit && buttonId) {
    track('click_cta', { button_id: buttonId, button_name: el.textContent?.trim(), button_location: location_ });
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

/** Button impressions (first-party only): a CTA counts as seen once per page view when half visible. */
function observeButtons(): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  const seen = new WeakSet<Element>();
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.5 || seen.has(entry.target)) continue;
        seen.add(entry.target);
        io.unobserve(entry.target);
        const id = buttonIdOf(entry.target);
        const label = entry.target.getAttribute('data-analytics-name') ?? entry.target.getAttribute('aria-label') ?? entry.target.textContent?.trim() ?? '';
        track('cta_impression', { button_id: id, button_name: label.slice(0, 100), button_location: locationOf(entry.target) }, { once: `imp:${id}` });
      }
    },
    { threshold: [0.5] },
  );
  const scan = () => document.querySelectorAll(CTA_SELECTOR).forEach((el) => io.observe(el));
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
  let maxPercent = 0;
  // Time the page was actually visible (tab in front), for the reading report.
  let visibleSince: number | null = document.visibilityState === 'visible' ? Date.now() : null;
  let visibleMs = 0;
  const onVisibility = () => {
    if (document.visibilityState === 'visible') visibleSince = Date.now();
    else if (visibleSince) {
      visibleMs += Date.now() - visibleSince;
      visibleSince = null;
    }
  };
  let reported = false;
  // Cleanup runs after client-side navigation has already changed the URL: keep this page's path.
  const pagePath = location.pathname;
  const pageTitle = document.title;
  const report = () => {
    if (reported) return;
    reported = true;
    const total = visibleMs + (visibleSince ? Date.now() - visibleSince : 0);
    if (total < 1000) return;
    track('page_engagement', { page_path: pagePath, page_title: pageTitle, engaged_seconds: Math.min(3600, Math.round(total / 1000)), percent_scrolled: Math.round(maxPercent) });
    flush(true);
  };
  const check = () => {
    frame = 0;
    const doc = document.documentElement;
    const scrollable = doc.scrollHeight - window.innerHeight;
    const percent = scrollable < 200 ? 100 : ((window.scrollY + window.innerHeight) / doc.scrollHeight) * 100;
    maxPercent = Math.max(maxPercent, Math.min(100, percent));
    if (scrollable < 200) return;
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
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', report);
  setTimeout(check, 500);
  return () => {
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', report);
    if (frame) cancelAnimationFrame(frame);
    report();
  };
}

export function AnalyticsProvider({ config, locale, snippets = [] }: { config: PublicAnalyticsConfig; locale: string; snippets?: TrackingSnippet[] }) {
  const pathname = usePathname();

  useEffect(() => {
    initAnalytics(config, locale);
    // Codes entered in the CRM (Пиксели и коды): each runs after the consent it needs.
    registerSnippets(snippets);
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [config, locale, snippets]);

  useEffect(() => {
    // React 19 has already put the new page's <title> in place when effects run.
    pageView(`${location.pathname}${location.search}`);
    const stopViews = observeViews();
    const stopButtons = observeButtons();
    const stopScroll = observeScroll();
    return () => {
      stopViews();
      stopButtons();
      stopScroll();
    };
  }, [pathname]);

  return <ConsentBanner />;
}

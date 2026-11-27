'use client';

import { useEffect, useRef, useState } from 'react';
import { formatPrice, useCatalog } from '@/components/CatalogContext';
import { LocaleLink } from '@/components/LocaleLink';
import { RoomImage } from '@/components/RoomImage';
import { LiteYouTube } from '@/components/sections/ExamplesSection';
import { useLanguage } from '@/components/LanguageContext';
import { attributionPayload, newEventId, registerSnippets, track } from '@/lib/analytics/client';
import { isEmptyBlock, type Block, type Cta } from '@/lib/landing/blocks';
import type { TrackingSnippet } from '@/lib/marketing/tracking';
import { ROOM_CONTENT } from '@/lib/rooms-content';

// Public rendering of a landing page built in the CRM. Every button carries
// data-analytics-id (its tracking id), so impressions, clicks and CTR are
// counted per button; sections are reported as lp-<type>.

const T = {
  ru: {
    name: 'Имя',
    phone: 'Телефон',
    email: 'Email (необязательно)',
    comment: 'Комментарий (необязательно)',
    agree: 'Я согласен(на) с',
    privacy: 'политикой конфиденциальности',
    sending: 'Отправляем…',
    error: 'Не удалось отправить. Проверьте телефон или напишите нам в WhatsApp.',
    errName: 'Укажите имя',
    errPhone: 'Укажите телефон, например +7 700 123 45 67',
    errAgree: 'Нужно согласие на обработку данных',
    orWrite: 'Или напишите нам:',
    from: 'от',
    min: 'мин',
    book: 'Записаться',
    capacity: 'до {n} чел.',
    equipment: 'Оборудование',
  },
  kk: {
    name: 'Аты',
    phone: 'Телефон',
    email: 'Email (міндетті емес)',
    comment: 'Пікір (міндетті емес)',
    agree: 'Мен келісемін:',
    privacy: 'құпиялылық саясаты',
    sending: 'Жіберілуде…',
    error: 'Жіберу мүмкін болмады. Телефонды тексеріңіз немесе WhatsApp-қа жазыңыз.',
    errName: 'Атыңызды көрсетіңіз',
    errPhone: 'Телефонды көрсетіңіз, мысалы +7 700 123 45 67',
    errAgree: 'Деректерді өңдеуге келісім қажет',
    orWrite: 'Немесе бізге жазыңыз:',
    from: 'бастап',
    min: 'мин',
    book: 'Жазылу',
    capacity: '{n} адамға дейін',
    equipment: 'Жабдықтар',
  },
} as const;

function CtaLink({ cta, className = '' }: { cta: Cta; className?: string }) {
  const cls = `${cta.style === 'secondary' ? 'btn-secondary' : 'btn-primary'} ${className}`;
  const data = { 'data-analytics-id': cta.trackingId, 'data-analytics-click': 'click_cta', 'data-analytics-name': cta.label };
  if (cta.href.startsWith('/') && !cta.href.startsWith('//')) {
    return (
      <LocaleLink href={cta.href.replace(/^\/kk(?=\/|$)/, '') || '/'} className={cls} {...data}>
        {cta.label}
      </LocaleLink>
    );
  }
  const external = cta.href.startsWith('https://');
  return (
    <a href={cta.href} className={cls} {...data} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {cta.label}
    </a>
  );
}

function Section({ block, children, tone = 'white' }: { block: Block; children: React.ReactNode; tone?: 'white' | 'light' | 'dark' }) {
  const bg = tone === 'dark' ? 'bg-black text-white' : tone === 'light' ? 'bg-bg-light' : 'bg-white';
  return (
    <section id={block.id} data-analytics-section={`lp-${block.type}`} className={`${bg} py-14 md:py-24`}>
      <div className="container-max">{children}</div>
    </section>
  );
}

function Heading({ text, sub, dark }: { text: string; sub?: string; dark?: boolean }) {
  if (!text && !sub) return null;
  return (
    <div className="mb-10 text-center md:mb-14">
      {text && <h2 className={`mb-3 ${dark ? 'text-white' : 'text-text-primary'}`}>{text}</h2>}
      {sub && <p className={`mx-auto max-w-2xl text-lg ${dark ? 'text-gray-300' : 'text-text-secondary'}`}>{sub}</p>}
    </div>
  );
}

function Hero({ block }: { block: Extract<Block, { type: 'hero' }> }) {
  return (
    <section id={block.id} data-analytics-section="lp-hero" className="relative overflow-hidden bg-black py-16 text-white md:py-32">
      {block.image && (
        // eslint-disable-next-line @next/next/no-img-element -- images chosen in the CRM (site files or allowed https hosts)
        <img src={block.image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
      )}
      <div className="container-max relative">
        <h1 className="mb-5 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl lg:text-6xl">{block.heading}</h1>
        {block.subheading && <p className="mb-8 max-w-2xl text-lg text-gray-200 md:text-xl">{block.subheading}</p>}
        {block.ctas.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {block.ctas.map((c) => (
              <CtaLink key={c.trackingId} cta={c} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Packages({ block }: { block: Extract<Block, { type: 'packages' }> }) {
  const { language } = useLanguage();
  const catalog = useCatalog();
  const t = T[language] ?? T.ru;
  const items =
    block.source === 'catalog'
      ? catalog.services.map((s) => ({
          key: s.slug,
          name: language === 'kk' ? s.nameKk : s.nameRu,
          price: `${formatPrice(s.basePrice)} ₸`,
          duration: `${s.defaultDuration} ${t.min}`,
          features: (language === 'kk' ? s.descriptionKk : s.descriptionRu).split(/\n+/).filter(Boolean).slice(0, 6),
          highlight: s.slug === 'pro',
          cta: { label: t.book, href: `/book?service=${s.slug}`, trackingId: `pkg-${s.slug}`, style: s.slug === 'pro' ? 'primary' : 'secondary' } as Cta,
        }))
      : block.items.map((it, i) => ({ key: `${i}`, ...it }));
  return (
    <Section block={block}>
      <Heading text={block.heading} sub={block.subheading} />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {items.map((it) => (
          <div
            key={it.key}
            data-analytics-view="package"
            data-analytics-id={it.key}
            data-analytics-label={it.name}
            className={`flex flex-col rounded-2xl p-6 md:p-8 ${it.highlight ? 'bg-white shadow-[0_4px_36px_rgba(191,90,20,0.18)] ring-1 ring-brand/50' : 'border border-border-light bg-bg-light'}`}
          >
            <h3 className="mb-2 text-2xl font-bold text-text-primary">{it.name}</h3>
            {it.price && <p className="mb-1 text-3xl font-bold text-brand-strong">{it.price}</p>}
            {it.duration && <p className="mb-5 text-sm text-text-secondary">{it.duration}</p>}
            {it.features.length > 0 && (
              <ul className="mb-6 flex-grow space-y-2 text-sm text-text-secondary">
                {it.features.map((f) => (
                  <li key={f}>✓ {f}</li>
                ))}
              </ul>
            )}
            {it.cta && <CtaLink cta={it.cta} className="mt-auto text-center" />}
          </div>
        ))}
      </div>
    </Section>
  );
}

function Rooms({ block }: { block: Extract<Block, { type: 'rooms' }> }) {
  const { language, t: tr } = useLanguage();
  const catalog = useCatalog();
  const t = T[language] ?? T.ru;
  const rooms = ROOM_CONTENT.filter((r) => !catalog.live || catalog.rooms.some((c) => c.slug === r.slug));
  return (
    <Section block={block} tone="light">
      <Heading text={block.heading} sub={block.subheading} />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {rooms.map((r) => {
          const c = catalog.rooms.find((x) => x.slug === r.slug);
          const title = tr(r.titleKey);
          return (
            <article key={r.slug} data-analytics-view="service" data-analytics-id={r.slug} data-analytics-label={title} className="overflow-hidden rounded-2xl border border-border-light bg-white">
              <RoomImage src={r.images[0]} alt={title} className="h-56" sizes="(max-width: 768px) 100vw, 33vw" />
              <div className="p-5">
                <h3 className="text-xl font-bold text-text-primary">{title}</h3>
                <p className="mt-1 text-sm text-text-secondary">
                  {r.size} · {t.capacity.replace('{n}', String(c?.capacity ?? r.fallbackCapacity))}
                </p>
              </div>
            </article>
          );
        })}
      </div>
      {block.equipment.length > 0 && (
        <div className="mt-10 rounded-2xl border border-border-light bg-white p-6">
          <h3 className="mb-3 text-lg font-bold text-text-primary">{t.equipment}</h3>
          <ul className="grid gap-2 text-sm text-text-secondary sm:grid-cols-2">
            {block.equipment.map((e) => (
              <li key={e}>• {e}</li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

function Gallery({ block }: { block: Extract<Block, { type: 'gallery' }> }) {
  return (
    <Section block={block}>
      <Heading text={block.heading} />
      {block.videos.length > 0 && (
        <div className="mb-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {block.videos.map((v) => (
            <div key={v} className="aspect-video overflow-hidden rounded-2xl bg-border-light">
              <LiteYouTube videoId={v} title={block.heading || 'Video'} />
            </div>
          ))}
        </div>
      )}
      {block.images.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {block.images.map((img) => (
            // eslint-disable-next-line @next/next/no-img-element -- images chosen in the CRM
            <img
              key={img.src}
              src={img.src}
              alt={img.alt}
              loading="lazy"
              className="aspect-square w-full cursor-zoom-in rounded-xl object-cover"
              onClick={() => track('view_gallery', { gallery_name: block.heading || block.id }, { once: `gallery:${block.id}` })}
            />
          ))}
        </div>
      )}
    </Section>
  );
}

function Reviews({ block }: { block: Extract<Block, { type: 'reviews' }> }) {
  if (block.items.length === 0) return null;
  return (
    <Section block={block} tone="light">
      <Heading text={block.heading} />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {block.items.map((r, i) => (
          <figure key={i} className="rounded-2xl border border-border-light bg-white p-6">
            <blockquote className="text-text-primary">«{r.text}»</blockquote>
            <figcaption className="mt-4 text-sm font-semibold text-text-secondary">
              {r.author}
              {r.source && <span className="font-normal"> · {r.source}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
    </Section>
  );
}

function Faq({ block }: { block: Extract<Block, { type: 'faq' }> }) {
  return (
    <Section block={block}>
      <Heading text={block.heading} />
      <div className="mx-auto max-w-3xl divide-y divide-border-light rounded-2xl border border-border-light">
        {block.items.map((item, i) => (
          <details key={i} className="group p-5" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && track('click_cta', { button_id: `faq-${i + 1}`, button_name: item.q, button_location: `lp-faq` })}>
            <summary className="cursor-pointer list-none font-semibold text-text-primary">{item.q}</summary>
            <p className="mt-3 whitespace-pre-line text-text-secondary">{item.a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16));
}

function LeadForm({ block, slug }: { block: Extract<Block, { type: 'form' }>; slug: string }) {
  const { language } = useLanguage();
  const catalog = useCatalog();
  const t = T[language] ?? T.ru;
  const [values, setValues] = useState({ name: '', phone: '', email: '', comment: '', agree: false, website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const key = useRef('');
  useEffect(() => {
    key.current = newKey();
  }, []);
  const set = (patch: Partial<typeof values>) => {
    track('form_start', { form_name: 'landing', landing_slug: slug }, { once: `form:${slug}`, scope: 'session' });
    setValues((v) => ({ ...v, ...patch }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (values.name.trim().length < 2) errs.name = t.errName;
    if (values.phone.replace(/\D/g, '').length < 10) errs.phone = t.errPhone;
    if (!values.agree) errs.agree = t.errAgree;
    setErrors(errs);
    if (Object.keys(errs).length || state === 'sending') return;
    setState('sending');
    track('form_submit', { form_name: 'landing', landing_slug: slug });
    const eventId = newEventId();
    try {
      const res = await fetch('/api/landing-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          name: values.name,
          phone: values.phone,
          email: block.showEmail ? values.email : '',
          comment: block.showComment ? values.comment : '',
          agreePrivacy: values.agree,
          locale: language,
          idempotencyKey: key.current,
          website: values.website,
          attribution: { ...attributionPayload(eventId), landingSlug: slug },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; duplicate?: boolean };
      if (res.ok && data.ok) {
        // Only after the server saved the request.
        if (!data.duplicate) track('generate_lead', { form_name: 'landing', landing_slug: slug }, { eventId, once: `lead:${key.current}`, scope: 'session' });
        setState('done');
        return;
      }
      setState('error');
    } catch {
      setState('error');
    }
  };
  const field = 'w-full rounded-card border border-border-light bg-white px-4 py-3 text-text-primary focus:outline-none focus:ring-2 focus:ring-brand-strong';
  return (
    <Section block={block} tone="light">
      <div className="mx-auto max-w-xl rounded-card border border-border-light bg-white p-6 md:p-8">
        {block.heading && <h2 className="mb-2 text-2xl font-bold text-text-primary md:text-3xl">{block.heading}</h2>}
        {block.text && <p className="mb-6 text-text-secondary">{block.text}</p>}
        {state === 'done' ? (
          <p role="status" className="rounded-card bg-green-50 p-4 font-semibold text-green-800" data-testid="landing-lead-success">
            {block.successText || '✓'}
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <div>
              <label htmlFor={`${block.id}-name`} className="mb-1 block text-sm font-semibold">
                {t.name}
              </label>
              <input id={`${block.id}-name`} value={values.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" className={field} aria-invalid={Boolean(errors.name)} />
              {errors.name && <p className="mt-1 text-sm text-red-700">{errors.name}</p>}
            </div>
            <div>
              <label htmlFor={`${block.id}-phone`} className="mb-1 block text-sm font-semibold">
                {t.phone}
              </label>
              <input id={`${block.id}-phone`} type="tel" inputMode="tel" value={values.phone} onChange={(e) => set({ phone: e.target.value })} autoComplete="tel" placeholder="+7 700 123 45 67" className={field} aria-invalid={Boolean(errors.phone)} />
              {errors.phone && <p className="mt-1 text-sm text-red-700">{errors.phone}</p>}
            </div>
            {block.showEmail && (
              <div>
                <label htmlFor={`${block.id}-email`} className="mb-1 block text-sm font-semibold">
                  {t.email}
                </label>
                <input id={`${block.id}-email`} type="email" value={values.email} onChange={(e) => set({ email: e.target.value })} autoComplete="email" className={field} />
              </div>
            )}
            {block.showComment && (
              <div>
                <label htmlFor={`${block.id}-comment`} className="mb-1 block text-sm font-semibold">
                  {t.comment}
                </label>
                <textarea id={`${block.id}-comment`} value={values.comment} onChange={(e) => set({ comment: e.target.value })} rows={3} className={field} />
              </div>
            )}
            <div className="hidden" aria-hidden="true">
              <input tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => setValues((v) => ({ ...v, website: e.target.value }))} />
            </div>
            <label className="flex items-start gap-2 text-sm text-text-secondary">
              <input type="checkbox" checked={values.agree} onChange={(e) => set({ agree: e.target.checked })} className="mt-1 h-4 w-4" />
              <span>
                {t.agree}{' '}
                <LocaleLink href="/privacy" className="text-brand-ink underline underline-offset-2">
                  {t.privacy}
                </LocaleLink>
              </span>
            </label>
            {errors.agree && <p className="text-sm text-red-700">{errors.agree}</p>}
            {state === 'error' && (
              <p role="alert" className="rounded-card border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {t.error}
              </p>
            )}
            <button type="submit" className="btn-primary w-full" disabled={state === 'sending'} data-analytics-id={`${block.id}-submit`}>
              {state === 'sending' ? t.sending : block.buttonLabel}
            </button>
          </form>
        )}
        {(block.whatsappButton || (block.telegramButton && catalog.contacts.telegram)) && (
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border-light pt-5 text-sm">
            <span className="text-text-secondary">{t.orWrite}</span>
            {block.whatsappButton && (
              <a href={`https://wa.me/${catalog.contacts.whatsapp}`} target="_blank" rel="noopener noreferrer" className="btn-secondary !py-2" data-analytics-id={`${block.id}-whatsapp`}>
                WhatsApp
              </a>
            )}
            {block.telegramButton && catalog.contacts.telegram && (
              <a href={`https://t.me/${catalog.contacts.telegram}`} target="_blank" rel="noopener noreferrer" className="btn-secondary !py-2" data-analytics-id={`${block.id}-telegram`}>
                Telegram
              </a>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

function TextBlock({ block }: { block: Extract<Block, { type: 'text' }> }) {
  return (
    <Section block={block}>
      <div className="mx-auto max-w-3xl">
        {block.heading && <h2 className="mb-5 text-text-primary">{block.heading}</h2>}
        {block.body.split(/\n{2,}/).map((p, i) => (
          <p key={i} className="mb-4 whitespace-pre-line text-lg leading-relaxed text-text-secondary">
            {p}
          </p>
        ))}
      </div>
    </Section>
  );
}

function CtaBlock({ block }: { block: Extract<Block, { type: 'cta' }> }) {
  return (
    <Section block={block} tone="dark">
      <div className="text-center">
        {block.heading && <h2 className="mb-3 text-white">{block.heading}</h2>}
        {block.text && <p className="mx-auto mb-8 max-w-2xl text-lg text-gray-300">{block.text}</p>}
        <div className="flex flex-wrap justify-center gap-3">
          {block.ctas.map((c) => (
            <CtaLink key={c.trackingId} cta={c} />
          ))}
        </div>
      </div>
    </Section>
  );
}

export function LandingBlocks({ blocks, slug, scripts }: { blocks: Block[]; slug: string; scripts: TrackingSnippet[] }) {
  useEffect(() => {
    // Page-only codes (Пиксели и коды of this landing page), after the matching consent.
    registerSnippets(scripts.filter((s) => s.enabled && s.code.trim()).map((s) => ({ ...s, id: `lp-${slug}-${s.id}` })));
  }, [scripts, slug]);
  return (
    <div data-landing={slug}>
      {blocks.filter((b) => !isEmptyBlock(b)).map((b) => {
        switch (b.type) {
          case 'hero':
            return <Hero key={b.id} block={b} />;
          case 'packages':
            return <Packages key={b.id} block={b} />;
          case 'rooms':
            return <Rooms key={b.id} block={b} />;
          case 'gallery':
            return <Gallery key={b.id} block={b} />;
          case 'reviews':
            return <Reviews key={b.id} block={b} />;
          case 'faq':
            return <Faq key={b.id} block={b} />;
          case 'form':
            return <LeadForm key={b.id} block={b} slug={slug} />;
          case 'text':
            return <TextBlock key={b.id} block={b} />;
          case 'cta':
            return <CtaBlock key={b.id} block={b} />;
        }
      })}
    </div>
  );
}

// Landing pages built in the CRM: block types, their fields and validation.
// Pure module (CRM editor, public renderer, server actions, tests).
//
// Every button (CTA) has a tracking id: it becomes data-analytics-id on the
// page, so its impressions, clicks and CTR show up in CRM → Аналитика → Кнопки.

import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max).default('');

/** Links a button may point to: site paths, https, phone, email, WhatsApp, Telegram, page anchors. */
const HREF_RE = /^(\/[^\s]*|#[\w-]*|https:\/\/[^\s]+|tel:\+?[\d\s()-]{5,20}|mailto:[^\s@]+@[^\s@]+)$/i;
export const TRACKING_ID_RE = /^[a-z0-9][a-z0-9_.-]{1,47}$/;

export const ctaSchema = z.object({
  label: z.string().trim().min(1, 'Текст кнопки не может быть пустым').max(60),
  href: z.string().trim().max(500).refine((v) => HREF_RE.test(v), { message: 'Ссылка кнопки: /путь, https://…, tel:, mailto: или #якорь' }),
  /** Name in the button report, e.g. "hero-book". */
  trackingId: z.string().trim().toLowerCase().refine((v) => TRACKING_ID_RE.test(v), { message: 'ID кнопки: латиница, цифры, - _ . (2–48)' }),
  style: z.enum(['primary', 'secondary']).default('primary'),
});
export type Cta = z.infer<typeof ctaSchema>;

/** Images: files of the site (/images/…) or https URLs (their domain must be allowed in Пиксели и коды → CSP). */
const imageSrc = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^\/images\/[\w./-]+\.(jpe?g|png|webp|avif|svg)$/i.test(v) || /^https:\/\/[^\s]+$/i.test(v), { message: 'Изображение: /images/… или https://…' });

const id = z.string().regex(/^[\w-]{4,40}$/);

export const blockSchema = z.discriminatedUnion('type', [
  z.object({
    id,
    type: z.literal('hero'),
    heading: z.string().trim().min(1, 'Заголовок первого экрана не может быть пустым').max(140),
    subheading: text(400),
    image: imageSrc.default(''),
    ctas: z.array(ctaSchema).max(2).default([]),
  }),
  z.object({
    id,
    type: z.literal('packages'),
    heading: text(140),
    subheading: text(400),
    /** catalog = tariffs and prices from the CRM catalogue (always up to date); custom = the items below. */
    source: z.enum(['catalog', 'custom']).default('catalog'),
    items: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          price: text(40),
          duration: text(60),
          features: z.array(z.string().trim().min(1).max(160)).max(12).default([]),
          highlight: z.boolean().default(false),
          cta: ctaSchema.optional(),
        }),
      )
      .max(6)
      .default([]),
  }),
  z.object({
    id,
    type: z.literal('rooms'),
    heading: text(140),
    subheading: text(400),
    /** Equipment list shown next to the rooms of the catalogue. */
    equipment: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  }),
  z.object({
    id,
    type: z.literal('gallery'),
    heading: text(140),
    images: z.array(z.object({ src: imageSrc, alt: text(140) })).max(24).default([]),
    /** YouTube video ids (11 characters), click-to-play. */
    videos: z.array(z.string().trim().regex(/^[\w-]{11}$/, 'YouTube: id из 11 символов')).max(9).default([]),
  }),
  z.object({
    id,
    type: z.literal('reviews'),
    heading: text(140),
    /** Real reviews only (the CRM says so next to the field). */
    items: z.array(z.object({ author: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(800), source: text(80) })).max(12).default([]),
  }),
  z.object({
    id,
    type: z.literal('faq'),
    heading: text(140),
    items: z.array(z.object({ q: z.string().trim().min(1).max(200), a: z.string().trim().min(1).max(1500) })).max(20).default([]),
  }),
  z.object({
    id,
    type: z.literal('form'),
    heading: text(140),
    text: text(500),
    buttonLabel: z.string().trim().min(1).max(60).default('Оставить заявку'),
    successText: text(300),
    showEmail: z.boolean().default(false),
    showComment: z.boolean().default(true),
    whatsappButton: z.boolean().default(true),
    telegramButton: z.boolean().default(false),
  }),
  z.object({
    id,
    type: z.literal('text'),
    heading: text(140),
    body: text(5000),
  }),
  z.object({
    id,
    type: z.literal('cta'),
    heading: text(140),
    text: text(400),
    ctas: z.array(ctaSchema).max(3).default([]),
  }),
]);
export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block['type'];
export const BLOCK_TYPES: BlockType[] = ['hero', 'packages', 'rooms', 'gallery', 'reviews', 'faq', 'form', 'text', 'cta'];

export const blocksSchema = z.array(blockSchema).max(30, 'Не больше 30 блоков');

/** Addresses that belong to the site itself and cannot be landing slugs. */
export const RESERVED_SLUGS = new Set([
  'admin', 'api', 'kk', 'ru', 'en', 'lp', 'lp-preview', 'pay', 'book', 'rooms', 'pricing', 'studio-tour', 'contacts', 'terms', 'privacy',
  'page-not-found', 'images', 'videos', 'translations', 'sitemap', 'robots', 'favicon', 'icon', '_next',
]);
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,59}$/;

export const landingMetaSchema = z.object({
  title: z.string().trim().min(2, 'Название страницы: не короче 2 символов').max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => SLUG_RE.test(v), { message: 'Адрес: латиница, цифры и дефис, 2–60 символов' })
    .refine((v) => !RESERVED_SLUGS.has(v), { message: 'Этот адрес занят страницей сайта' }),
  locale: z.enum(['ru', 'kk']).default('ru'),
  metaDescription: text(300),
  isPublished: z.boolean().default(false),
  indexable: z.boolean().default(false),
});

export function newBlockId(): string {
  return `b${Math.random().toString(36).slice(2, 10)}`;
}

/** A sensible starting block of each type (texts in the page language). */
export function defaultBlock(type: BlockType, locale: 'ru' | 'kk' = 'ru'): Block {
  const kk = locale === 'kk';
  const book = (trackingId: string): Cta => ({ label: kk ? 'Жазылу' : 'Записаться', href: kk ? '/kk/book' : '/book', trackingId, style: 'primary' });
  const id = newBlockId();
  switch (type) {
    case 'hero':
      return { id, type, heading: kk ? 'Подкаст студиясы Шымкентте' : 'Подкаст-студия в Шымкенте', subheading: '', image: '', ctas: [book('hero-book')] };
    case 'packages':
      return { id, type, heading: kk ? 'Тарифтер' : 'Тарифы', subheading: '', source: 'catalog', items: [] };
    case 'rooms':
      return { id, type, heading: kk ? 'Залдар мен жабдықтар' : 'Залы и оборудование', subheading: '', equipment: [] };
    case 'gallery':
      return { id, type, heading: kk ? 'Жұмыс мысалдары' : 'Примеры работ', images: [], videos: [] };
    case 'reviews':
      return { id, type, heading: kk ? 'Пікірлер' : 'Отзывы', items: [] };
    case 'faq':
      return { id, type, heading: kk ? 'Жиі қойылатын сұрақтар' : 'Частые вопросы', items: [] };
    case 'form':
      return {
        id,
        type,
        heading: kk ? 'Өтінім қалдырыңыз' : 'Оставьте заявку',
        text: kk ? 'Біз 15 минут ішінде хабарласамыз.' : 'Мы свяжемся с вами в течение 15 минут.',
        buttonLabel: kk ? 'Өтінім жіберу' : 'Оставить заявку',
        successText: kk ? 'Рақмет! Жақын арада хабарласамыз.' : 'Спасибо! Мы скоро свяжемся с вами.',
        showEmail: false,
        showComment: true,
        whatsappButton: true,
        telegramButton: false,
      };
    case 'text':
      return { id, type, heading: '', body: '' };
    case 'cta':
      return { id, type, heading: kk ? 'Жазылуға дайынсыз ба?' : 'Готовы записаться?', text: '', ctas: [book('cta-book')] };
  }
}

/** Starter page: hero, tariffs, rooms, examples, FAQ, form. */
export function starterBlocks(locale: 'ru' | 'kk'): Block[] {
  return (['hero', 'packages', 'rooms', 'gallery', 'faq', 'form'] as BlockType[]).map((t) => defaultBlock(t, locale));
}

/** All tracking ids of the page's buttons (they must be unique on the page). */
export function trackingIds(blocks: Block[]): string[] {
  const ids: string[] = [];
  for (const b of blocks) {
    if (b.type === 'hero' || b.type === 'cta') ids.push(...b.ctas.map((c) => c.trackingId));
    if (b.type === 'packages') for (const it of b.items) if (it.cta) ids.push(it.cta.trackingId);
  }
  return ids;
}

export function duplicateTrackingIds(blocks: Block[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of trackingIds(blocks)) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/** Public address of a landing (Kazakh pages live under /kk). */
export function landingPath(slug: string, locale: string): string {
  return `/${locale === 'kk' ? 'kk/' : ''}${slug}`;
}

/** A block without content (e.g. a starter FAQ with no questions yet) is not shown on the site. */
export function isEmptyBlock(b: Block): boolean {
  switch (b.type) {
    case 'gallery':
      return b.images.every((i) => !i.src) && b.videos.length === 0;
    case 'reviews':
    case 'faq':
      return b.items.length === 0;
    case 'packages':
      return b.source === 'custom' && b.items.length === 0;
    case 'text':
      return !b.heading && !b.body;
    case 'cta':
      return !b.heading && !b.text && b.ctas.length === 0;
    default:
      return false;
  }
}

// Traffic source classification and first/last-touch attribution. Pure module.
//
// A "touch" describes how a visit started: UTM tags, which ad click id was
// present, the referring site and the landing page. The browser keeps
//   - the last touch of the current visit (sessionStorage, no identifiers),
//   - the first and last known touch (localStorage) only with analytics consent,
//   - ad click ids only with advertising consent,
// and sends them with a booking or tour request (MarketingAttribution).

import { z } from 'zod';

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

/**
 * Ad click ids appended to landing URLs by the platforms:
 * Google Ads (gclid; gbraid / wbraid for iOS), Meta (fbclid), TikTok (ttclid),
 * Reddit (rdt_cid), X (twclid), Pinterest (epik), Microsoft Ads (msclkid), Yandex Direct (yclid),
 * ChatGPT Ads (oppref). Extra parameters (utm_id, custom ones from the CRM) are kept as well.
 */
export const CLICK_ID_KEYS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'rdt_cid', 'twclid', 'epik', 'msclkid', 'yclid', 'oppref'] as const;
export type ClickIdKey = (typeof CLICK_ID_KEYS)[number];
export type ClickIds = Partial<Record<string, string>>;

/** Click ids that only ever come from a paid ad click (fbclid is also added to organic links). */
const PAID_CLICK_IDS: Record<string, string> = {
  gclid: 'google',
  gbraid: 'google',
  wbraid: 'google',
  ttclid: 'tiktok',
  rdt_cid: 'reddit',
  twclid: 'x',
  epik: 'pinterest',
  oppref: 'chatgpt',
  msclkid: 'microsoft',
  yclid: 'yandex',
};

export const AD_PLATFORMS = ['google', 'meta', 'tiktok', 'reddit', 'pinterest', 'x', 'chatgpt', 'yandex', 'microsoft', 'other'] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];
export const PLATFORM_NAMES: Record<string, string> = {
  google: 'Google',
  meta: 'Meta (Facebook / Instagram)',
  tiktok: 'TikTok',
  reddit: 'Reddit',
  pinterest: 'Pinterest',
  x: 'X (Twitter)',
  chatgpt: 'ChatGPT',
  ai: 'AI-ассистенты',
  yandex: 'Яндекс',
  microsoft: 'Microsoft / Bing',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  vk: 'VK',
  '2gis': '2ГИС',
  direct: 'Прямой заход',
  other: 'Другое',
};

export type Channel = 'paid' | 'organic_search' | 'organic_social' | 'ai_assistant' | 'referral' | 'email' | 'direct';
export const CHANNEL_NAMES: Record<Channel, string> = {
  paid: 'Реклама',
  organic_search: 'Поиск',
  organic_social: 'Соцсети',
  ai_assistant: 'AI-ассистенты',
  referral: 'Сайты-источники',
  email: 'Email',
  direct: 'Прямые заходы',
};

const PAID_MEDIUMS = /^(cpc|ppc|paid|paid[_ -]?social|paidsocial|cpm|cpv|display|banner|ads?|retargeting|remarketing|video|social[_ -]?paid)$/i;

const SOURCE_ALIASES: [RegExp, string][] = [
  [/^(google|adwords|youtube|gads)$/i, 'google'],
  [/^(facebook|fb|instagram|ig|meta|messenger|threads)$/i, 'meta'],
  [/^(tiktok|tt)$/i, 'tiktok'],
  [/^reddit$/i, 'reddit'],
  [/^(x|twitter)$/i, 'x'],
  [/^(pinterest|pin)$/i, 'pinterest'],
  [/^(chatgpt|openai|chatgpt\.com)$/i, 'chatgpt'],
  [/^(yandex|ya|yandex[_.]direct)$/i, 'yandex'],
  [/^(bing|microsoft)$/i, 'microsoft'],
  [/^(telegram|tg)$/i, 'telegram'],
  [/^(whatsapp|wa)$/i, 'whatsapp'],
  [/^(vk|vkontakte)$/i, 'vk'],
  [/^2gis$/i, '2gis'],
];

const SEARCH_HOSTS: [RegExp, string][] = [
  [/(^|\.)google\./, 'google'],
  [/(^|\.)yandex\.|(^|\.)ya\.ru$/, 'yandex'],
  [/(^|\.)bing\.com$/, 'microsoft'],
  [/(^|\.)duckduckgo\.com$/, 'other'],
  [/(^|\.)search\.yahoo\.com$/, 'other'],
];

const SOCIAL_HOSTS: [RegExp, string][] = [
  [/(^|\.)(facebook|fb|instagram|messenger|threads)\.(com|net)$|^fb\.me$/, 'meta'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/^t\.co$|(^|\.)(twitter|x)\.com$/, 'x'],
  [/^t\.me$|(^|\.)telegram\.(org|me)$|^web\.telegram\.org$/, 'telegram'],
  [/(^|\.)whatsapp\.com$|^wa\.me$/, 'whatsapp'],
  [/(^|\.)vk\.(com|ru)$/, 'vk'],
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'google'],
  [/(^|\.)2gis\.(kz|ru|com)$/, '2gis'],
  [/(^|\.)pinterest\.[a-z.]+$|^pin\.it$/, 'pinterest'],
];

/** AI assistants that send visitors with a link (answers citing the site). */
const AI_HOSTS: [RegExp, string][] = [
  [/(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$|(^|\.)openai\.com$/, 'chatgpt'],
  [/(^|\.)perplexity\.ai$/, 'ai'],
  [/^gemini\.google\.com$/, 'ai'],
  [/(^|\.)copilot\.microsoft\.com$/, 'ai'],
  [/(^|\.)claude\.ai$/, 'ai'],
];

function aliasSource(source: string): string | null {
  for (const [re, platform] of SOURCE_ALIASES) if (re.test(source.trim())) return platform;
  return null;
}

function matchHost(host: string, table: [RegExp, string][]): string | null {
  for (const [re, platform] of table) if (re.test(host)) return platform;
  return null;
}

export interface TouchInput {
  utm: Partial<Record<(typeof UTM_KEYS)[number], string>>;
  clickIds: ClickIds;
  referrerHost: string | null;
}

/** Platform + channel of a visit. */
export function classifyTouch(input: TouchInput): { platform: string; channel: Channel } {
  const source = input.utm.utm_source?.trim().toLowerCase() || null;
  const medium = input.utm.utm_medium?.trim().toLowerCase() || null;
  const paidClick = CLICK_ID_KEYS.find((k) => input.clickIds[k] && PAID_CLICK_IDS[k]);

  if (paidClick) return { platform: PAID_CLICK_IDS[paidClick], channel: 'paid' };
  if (source) {
    const platform = aliasSource(source) ?? (input.clickIds.fbclid ? 'meta' : 'other');
    if (medium && PAID_MEDIUMS.test(medium)) return { platform, channel: 'paid' };
    if (medium === 'email' || medium === 'newsletter' || source === 'email') return { platform: 'other', channel: 'email' };
    if (medium === 'organic' && (platform === 'google' || platform === 'yandex' || platform === 'microsoft')) return { platform, channel: 'organic_search' };
    if (platform === 'chatgpt') return { platform, channel: 'ai_assistant' };
    if (['meta', 'tiktok', 'reddit', 'pinterest', 'x', 'telegram', 'whatsapp', 'vk'].includes(platform)) return { platform, channel: 'organic_social' };
    return { platform, channel: 'referral' };
  }
  if (input.clickIds.fbclid) return { platform: 'meta', channel: 'organic_social' };
  const host = input.referrerHost;
  if (host) {
    const ai = matchHost(host, AI_HOSTS);
    if (ai) return { platform: ai, channel: 'ai_assistant' };
    const search = matchHost(host, SEARCH_HOSTS);
    if (search) return { platform: search, channel: 'organic_search' };
    const social = matchHost(host, SOCIAL_HOSTS);
    if (social) return { platform: social, channel: 'organic_social' };
    return { platform: 'other', channel: 'referral' };
  }
  return { platform: 'direct', channel: 'direct' };
}

const short = (v: string | null | undefined, max = 120) => {
  const t = v?.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return t ? t.slice(0, max) : undefined;
};

export const touchSchema = z.object({
  at: z.string().datetime(),
  landingPath: z.string().max(200),
  referrerHost: z.string().max(120).optional(),
  source: z.string().max(120).optional(),
  medium: z.string().max(120).optional(),
  campaign: z.string().max(120).optional(),
  content: z.string().max(120).optional(),
  term: z.string().max(120).optional(),
  platform: z.string().max(32),
  channel: z.enum(['paid', 'organic_search', 'organic_social', 'ai_assistant', 'referral', 'email', 'direct']),
  clickIdType: z.string().max(16).optional(),
});
export type Touch = z.infer<typeof touchSchema>;

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/**
 * Touch of a landing on `url` coming from `referrer`. Returns null for internal
 * navigation without campaign data (the visit continues, nothing new to record).
 */
export function touchFromLanding(
  url: URL,
  referrer: string | null,
  siteHost: string,
  now: Date = new Date(),
  extraParams: string[] = [],
): { touch: Touch; clickIds: ClickIds } | null {
  const params = url.searchParams;
  const utm: TouchInput['utm'] = {};
  for (const key of UTM_KEYS) {
    const v = short(params.get(key));
    if (v) utm[key] = v;
  }
  const clickIds: ClickIds = {};
  for (const key of [...CLICK_ID_KEYS, ...extraParams.filter((p) => /^[a-z][a-z0-9_]{1,30}$/i.test(p))]) {
    const v = params.get(key)?.trim();
    if (v && /^[\w.\-~]{4,500}$/.test(v)) clickIds[key] = v;
  }
  let referrerHost = hostOf(referrer);
  const self = siteHost.toLowerCase().replace(/^www\./, '');
  if (referrerHost === self) referrerHost = null;
  const hasCampaign = Object.keys(utm).length > 0 || Object.keys(clickIds).length > 0;
  if (!hasCampaign && hostOf(referrer) === self) return null;

  const { platform, channel } = classifyTouch({ utm, clickIds, referrerHost });
  const clickIdType = CLICK_ID_KEYS.find((k) => clickIds[k]);
  const touch: Touch = {
    at: now.toISOString(),
    landingPath: url.pathname.slice(0, 200) || '/',
    ...(referrerHost ? { referrerHost: referrerHost.slice(0, 120) } : {}),
    ...(utm.utm_source ? { source: utm.utm_source } : referrerHost ? { source: referrerHost.slice(0, 120) } : {}),
    ...(utm.utm_medium ? { medium: utm.utm_medium } : channel === 'organic_search' ? { medium: 'organic' } : referrerHost ? { medium: 'referral' } : {}),
    ...(utm.utm_campaign ? { campaign: utm.utm_campaign } : {}),
    ...(utm.utm_content ? { content: utm.utm_content } : {}),
    ...(utm.utm_term ? { term: utm.utm_term } : {}),
    platform,
    channel,
    ...(clickIdType ? { clickIdType } : {}),
  };
  return { touch, clickIds };
}

/** Attribution window for the stored last non-direct touch. */
export const LAST_TOUCH_DAYS = 90;

/**
 * Last-non-direct-click rule: a direct visit does not replace a recent
 * campaign / search / referral touch; anything else does.
 */
export function nextLastTouch(previous: Touch | null, incoming: Touch, now: Date = new Date()): Touch {
  if (!previous) return incoming;
  const fresh = now.getTime() - new Date(previous.at).getTime() < LAST_TOUCH_DAYS * 86_400_000;
  if (incoming.channel === 'direct' && previous.channel !== 'direct' && fresh) return previous;
  return incoming;
}

/** What the browser sends with a booking / tour request (all optional). */
export const attributionPayloadSchema = z
  .object({
    visitorId: z.string().regex(/^[\w-]{8,64}$/).optional(),
    sessionId: z.string().regex(/^[\w-]{8,64}$/).optional(),
    lastTouch: touchSchema.optional(),
    firstTouch: touchSchema.optional(),
    clickIds: z
      .record(z.string().regex(/^[a-z][a-z0-9_]{1,30}$/i), z.string().regex(/^[\w.\-~]{4,500}$/))
      .refine((r) => Object.keys(r).length <= 20)
      .optional(),
    landingSlug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,59}$/).optional(),
    browserIds: z
      .object({
        gaClientId: z.string().regex(/^\d+\.\d+$/).optional(),
        fbp: z.string().regex(/^fb\.\d\.\d+\.\d+$/).optional(),
        fbc: z.string().regex(/^fb\.\d\.\d+\.[\w.\-~]+$/).max(600).optional(),
        ttp: z.string().regex(/^[\w.\-~]{6,200}$/).optional(),
        epik: z.string().regex(/^[\w.\-~]{6,500}$/).optional(),
        userAgent: z.string().max(400).optional(),
      })
      .optional(),
    consent: z.object({ analytics: z.boolean(), advertising: z.boolean() }).optional(),
    eventId: z.string().regex(/^[\w-]{8,64}$/).optional(),
  })
  .optional()
  .catch(undefined);
export type AttributionPayload = NonNullable<z.infer<typeof attributionPayloadSchema>>;

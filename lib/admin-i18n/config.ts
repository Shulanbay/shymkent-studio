// Languages of the CRM (admin panel). Pure module: browser, server, tests.
// The public site has its own two-language routing (lib/i18n.ts); the CRM is
// not routed by language — the choice is stored in the user's profile.

export const ADMIN_LOCALES = ['ru', 'kk', 'en'] as const;
export type AdminLocale = (typeof ADMIN_LOCALES)[number];

/** Default for every role (the analysts included) until the user picks another language. */
export const DEFAULT_ADMIN_LOCALE: AdminLocale = 'ru';
/** Used for any text missing in the chosen language. */
export const FALLBACK_ADMIN_LOCALE: AdminLocale = 'en';

/** Remembers the choice on this browser (login page, before the profile is known). */
export const ADMIN_LOCALE_COOKIE = 'ss_admin_lang';

export const INTL_LOCALE: Record<AdminLocale, string> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' };

/** Shown in the switcher in the language itself. */
export const LOCALE_NAMES: Record<AdminLocale, string> = { ru: 'Русский', kk: 'Қазақша', en: 'English' };
export const LOCALE_SHORT: Record<AdminLocale, string> = { ru: 'RU', kk: 'KK', en: 'EN' };

export function isAdminLocale(value: unknown): value is AdminLocale {
  return typeof value === 'string' && (ADMIN_LOCALES as readonly string[]).includes(value);
}

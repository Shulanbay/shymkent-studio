'use client';

import { createContext, useCallback, useContext, useEffect } from 'react';
import { LOCALE_COOKIE, type Locale, localizePath } from '@/lib/i18n';
import { getTranslation, type Language } from '@/lib/translations';

interface LanguageContextType {
  language: Language;
  /** Translation by dotted key from public/translations/{ru,kk}.json. */
  t: (key: string) => string;
  /** Internal link in the current language: "/book" → "/kk/book" on the Kazakh site. */
  href: (path: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

/** Remembers an explicit choice, so an unprefixed link opens the chosen language next time. */
export function rememberLanguage(lang: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${lang}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

// The language comes from the URL (/ = Russian, /kk = Kazakh) and is rendered
// on the server, so search engines and the first paint already see the right
// language — nothing switches after loading.
export function LanguageProvider({ language, children }: { language: Language; children: React.ReactNode }) {
  // Visitors who chose Kazakh before the /kk pages existed (stored in the browser).
  useEffect(() => {
    try {
      if (window.localStorage.getItem('language')) window.localStorage.removeItem('language');
    } catch {
      // storage blocked
    }
  }, []);

  const t = useCallback((key: string) => getTranslation(language, key) as string, [language]);
  const href = useCallback((path: string) => localizePath(path, language), [language]);

  return <LanguageContext.Provider value={{ language, t, href }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within LanguageProvider');
  }
  return context;
}

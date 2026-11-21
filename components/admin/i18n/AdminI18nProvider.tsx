'use client';

import { createContext, useContext, useMemo } from 'react';
import type { AdminLocale } from '@/lib/admin-i18n/config';
import { createFormat, type Formatters, type MessageKey, type Vars } from '@/lib/admin-i18n';

interface Ctx {
  locale: AdminLocale;
  t: (key: MessageKey, vars?: Vars) => string;
  f: Formatters;
  /** Text of a Server Action result: its key, or its Russian text looked up in the dictionary, or the text itself. */
  serverText: (raw: string | undefined, key?: string, vars?: Vars) => string | null;
}

const AdminI18nContext = createContext<Ctx | null>(null);

/** Gives client components of the CRM the texts of the current language (English fallback already applied). */
export function AdminI18nProvider({
  locale,
  messages,
  serverIndex,
  children,
}: {
  locale: AdminLocale;
  messages: Record<string, string>;
  serverIndex: Record<string, string>;
  children: React.ReactNode;
}) {
  const value = useMemo<Ctx>(() => {
    const t = (key: string, vars?: Vars): string => {
      const text = messages[key] ?? key;
      if (!vars) return text;
      return text.replace(/\{(\w+)\}/g, (m, n: string) => {
        if (!(n in vars)) return m;
        const v = vars[n];
        return typeof v === 'string' && v.startsWith('@') && v.length > 1 ? t(v.slice(1)) : String(v);
      });
    };
    return {
      locale,
      t,
      f: createFormat(locale),
      serverText: (raw, key, vars) => {
        if (key && messages[key]) return t(key, vars);
        if (!raw) return null;
        const found = serverIndex[raw];
        return found ? t(found, vars) : raw;
      },
    };
  }, [locale, messages, serverIndex]);
  return <AdminI18nContext.Provider value={value}>{children}</AdminI18nContext.Provider>;
}

export function useAdminI18n(): Ctx {
  const ctx = useContext(AdminI18nContext);
  if (!ctx) throw new Error('useAdminI18n outside AdminI18nProvider');
  return ctx;
}

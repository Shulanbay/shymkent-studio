'use client';

import { useEffect, useState } from 'react';
import { CONSENT_COOKIE, parseConsent, type ConsentState } from '@/lib/analytics/consent';
import { STORAGE_KEYS } from '@/lib/analytics/client';
import { useAdminI18n } from '../i18n/AdminI18nProvider';

// Shows what this browser knows about analytics on the public site (same
// origin, so the CRM can read the consent cookie and the debug log).

interface LogEntry {
  kind: string;
  at: string;
  name?: string;
  event_id?: string;
  sent_to?: string[];
  first_party?: boolean;
  adapter?: string;
  error?: string;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked */
  }
}

export function BrowserDiagnostics() {
  const { t, f } = useAdminI18n();
  const [consent, setConsent] = useState<ConsentState | null | undefined>(undefined);
  const [gpc, setGpc] = useState(false);
  const [debug, setDebug] = useState(false);
  const [exclude, setExclude] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);

  const refresh = () => {
    const m = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]*)`));
    setConsent(parseConsent(m ? decodeURIComponent(m[1]) : null));
    setGpc((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true);
    setDebug(readLocal(STORAGE_KEYS.debug) === '1');
    setExclude(readLocal(STORAGE_KEYS.exclude) === '1');
    try {
      setLog(JSON.parse(readLocal(STORAGE_KEYS.log) ?? '[]') as LogEntry[]);
    } catch {
      setLog([]);
    }
  };
  useEffect(refresh, []);

  const consentText =
    consent === undefined
      ? '…'
      : consent === null
        ? t('bd.noChoice')
        : t('bd.state', { a: consent.analytics ? t('common.yes') : t('common.no'), m: consent.advertising ? t('common.yes') : t('common.no'), at: f.dateTime(new Date(consent.updatedAt)) });

  return (
    <div className="space-y-4 text-sm">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-text-secondary">{t('bd.consent')}</dt>
          <dd className="font-semibold">{consentText}</dd>
        </div>
        <div>
          <dt className="text-xs text-text-secondary">{t('bd.gpc')}</dt>
          <dd className="font-semibold">{gpc ? t('bd.gpcOn') : t('common.no')}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={debug}
            onChange={(e) => {
              writeLocal(STORAGE_KEYS.debug, e.target.checked ? '1' : null);
              if (!e.target.checked) writeLocal(STORAGE_KEYS.log, null);
              refresh();
            }}
          />
          {t('bd.debug')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={exclude}
            onChange={(e) => {
              writeLocal(STORAGE_KEYS.exclude, e.target.checked ? '1' : null);
              refresh();
            }}
          />
          {t('bd.exclude')}
        </label>
        <button type="button" className="underline underline-offset-2" onClick={refresh}>
          {t('common.refresh')}
        </button>
      </div>
      <p className="text-xs text-text-secondary">{t('bd.howTo')}</p>
      {debug && (
        <div className="overflow-x-auto">
          {log.length === 0 ? (
            <p className="text-text-secondary">{t('bd.empty')}</p>
          ) : (
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-border-light text-left text-text-secondary">
                  <th className="py-1 pr-2">{t('bd.time')}</th>
                  <th className="py-1 pr-2">{t('bd.kind')}</th>
                  <th className="py-1 pr-2">{t('bd.event')}</th>
                  <th className="py-1 pr-2">{t('bd.sentTo')}</th>
                  <th className="py-1 pr-2">event_id</th>
                </tr>
              </thead>
              <tbody>
                {log.map((e, i) => (
                  <tr key={i} className="border-b border-border-light">
                    <td className="py-1 pr-2 tabular-nums">{f.time(new Date(e.at))}</td>
                    <td className="py-1 pr-2">{e.kind}</td>
                    <td className="py-1 pr-2 font-semibold">{e.name ?? e.adapter ?? ''}</td>
                    <td className="py-1 pr-2">{[...(e.sent_to ?? []), ...(e.first_party ? ['first-party'] : [])].join(', ') || (e.error ?? '—')}</td>
                    <td className="py-1 pr-2 font-mono">{e.event_id?.slice(0, 13) ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

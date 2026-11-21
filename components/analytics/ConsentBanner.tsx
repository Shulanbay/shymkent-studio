'use client';

import { useEffect, useId, useState } from 'react';
import { LocaleLink } from '@/components/LocaleLink';
import { useLanguage } from '@/components/LanguageContext';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { CONSENT_SETTINGS_EVENT, getConsent, hasGlobalPrivacyControl, onConsentChange, readStoredConsent, setConsent } from '@/lib/analytics/client';
import type { ConsentState } from '@/lib/analytics/consent';

const TEXT = {
  ru: {
    title: 'Cookie и аналитика',
    body: 'Мы используем необходимые cookie для работы сайта. С вашего согласия — также аналитику (чтобы понимать, что улучшить) и рекламные cookie (Google, Meta, TikTok, Reddit, X), чтобы показывать рекламу тем, кому она интересна.',
    accept: 'Принять все',
    reject: 'Отклонить',
    settings: 'Настроить',
    sheetTitle: 'Настройки cookie',
    sheetDesc: 'Выбор можно изменить в любой момент по ссылке «Настройки cookie» внизу страницы.',
    necessary: 'Необходимые',
    necessaryDesc: 'Язык сайта, защита форм от спама, запоминание этого выбора. Отключить нельзя.',
    analytics: 'Аналитика',
    analyticsDesc: 'Статистика посещений: какие страницы и тарифы смотрят, откуда приходят. Google Analytics и наша собственная статистика без имён и телефонов.',
    advertising: 'Реклама',
    advertisingDesc: 'Пиксели рекламных площадок (Google Ads, Meta, TikTok, Reddit, X): измерение эффективности рекламы и ретаргетинг.',
    gpc: 'Ваш браузер передаёт сигнал Global Privacy Control, поэтому рекламные cookie выключены. Их можно включить здесь вручную.',
    save: 'Сохранить выбор',
    close: 'Закрыть',
    always: 'Всегда включены',
    policy: 'Подробнее',
  },
  kk: {
    title: 'Cookie және аналитика',
    body: 'Сайт жұмыс істеуі үшін қажетті cookie қолданамыз. Сіздің келісіміңізбен — аналитика (нені жақсарту керегін түсіну үшін) және жарнамалық cookie (Google, Meta, TikTok, Reddit, X) да қолданылады.',
    accept: 'Бәрін қабылдау',
    reject: 'Бас тарту',
    settings: 'Баптау',
    sheetTitle: 'Cookie баптаулары',
    sheetDesc: 'Таңдауды кез келген уақытта беттің төменгі жағындағы «Cookie баптаулары» сілтемесі арқылы өзгертуге болады.',
    necessary: 'Қажетті',
    necessaryDesc: 'Сайт тілі, формаларды спамнан қорғау, осы таңдауды есте сақтау. Өшіруге болмайды.',
    analytics: 'Аналитика',
    analyticsDesc: 'Кіру статистикасы: қандай беттер мен тарифтер қаралады, қайдан келеді. Google Analytics және аты-жөнсіз, телефонсыз өз статистикамыз.',
    advertising: 'Жарнама',
    advertisingDesc: 'Жарнама алаңдарының пиксельдері (Google Ads, Meta, TikTok, Reddit, X): жарнама тиімділігін өлшеу және ретаргетинг.',
    gpc: 'Браузеріңіз Global Privacy Control сигналын жібереді, сондықтан жарнамалық cookie өшірулі. Оларды осы жерде қолмен қосуға болады.',
    save: 'Таңдауды сақтау',
    close: 'Жабу',
    always: 'Әрқашан қосулы',
    policy: 'Толығырақ',
  },
} as const;

function Toggle({ id, label, description, checked, disabled, onChange, alwaysLabel }: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange?: (v: boolean) => void;
  alwaysLabel: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border-light py-4 last:border-0">
      <div>
        <label htmlFor={id} className="font-semibold text-text-primary">
          {label}
        </label>
        <p id={`${id}-desc`} className="mt-1 text-sm text-text-secondary">
          {description}
        </p>
      </div>
      {disabled ? (
        <span className="shrink-0 text-xs font-semibold text-text-secondary">{alwaysLabel}</span>
      ) : (
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-describedby={`${id}-desc`}
          checked={checked}
          onChange={(e) => onChange?.(e.target.checked)}
          className="mt-1 h-6 w-6 shrink-0 accent-[#EA580C]"
        />
      )}
    </div>
  );
}

export function ConsentBanner() {
  const { language } = useLanguage();
  const t = TEXT[language] ?? TEXT.ru;
  const [consent, setLocal] = useState<ConsentState | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [gpc, setGpc] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [advertising, setAdvertising] = useState(false);
  const titleId = useId();
  const prefix = useId();

  useEffect(() => {
    // This effect runs before the provider's (child effects first), so read the cookie directly.
    setLocal(getConsent() ?? readStoredConsent());
    setGpc(hasGlobalPrivacyControl());
    const off = onConsentChange(setLocal);
    const openSettings = () => {
      const c = getConsent() ?? readStoredConsent();
      setAnalytics(c?.analytics ?? false);
      setAdvertising(c?.advertising ?? false);
      setOpen(true);
    };
    window.addEventListener(CONSENT_SETTINGS_EVENT, openSettings);
    return () => {
      off();
      window.removeEventListener(CONSENT_SETTINGS_EVENT, openSettings);
    };
  }, []);

  const save = (choice: { analytics: boolean; advertising: boolean }) => {
    setConsent(choice);
    setOpen(false);
  };

  return (
    <>
      {consent === null && !open && (
        <div
          role="region"
          aria-labelledby={titleId}
          className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-2xl rounded-card border border-border-light bg-white p-4 shadow-2xl sm:p-5"
          data-testid="consent-banner"
        >
          <h2 id={titleId} className="text-base font-bold text-text-primary">
            {t.title}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {t.body}{' '}
            <LocaleLink href="/privacy#cookies" className="font-medium text-brand-ink underline underline-offset-2">
              {t.policy}
            </LocaleLink>
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-primary flex-1 !px-4 text-sm" onClick={() => save({ analytics: true, advertising: !gpc })}>
              {t.accept}
            </button>
            <button type="button" className="btn-secondary flex-1 !px-4 text-sm" onClick={() => save({ analytics: false, advertising: false })}>
              {t.reject}
            </button>
            <button
              type="button"
              className="btn-secondary !px-4 text-sm"
              onClick={() => {
                setAnalytics(false);
                setAdvertising(false);
                setOpen(true);
              }}
            >
              {t.settings}
            </button>
          </div>
        </div>
      )}
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t.sheetTitle}
        description={t.sheetDesc}
        closeLabel={t.close}
        footer={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1 text-sm" onClick={() => save({ analytics: false, advertising: false })}>
              {t.reject}
            </button>
            <button type="button" className="btn-primary flex-1 text-sm" onClick={() => save({ analytics, advertising })}>
              {t.save}
            </button>
          </div>
        }
      >
        {gpc && <p className="mb-2 rounded-xl bg-brand-soft p-3 text-sm text-text-primary">{t.gpc}</p>}
        <Toggle id={`${prefix}-n`} label={t.necessary} description={t.necessaryDesc} checked disabled alwaysLabel={t.always} />
        <Toggle id={`${prefix}-a`} label={t.analytics} description={t.analyticsDesc} checked={analytics} onChange={setAnalytics} alwaysLabel={t.always} />
        <Toggle id={`${prefix}-m`} label={t.advertising} description={t.advertisingDesc} checked={advertising} onChange={setAdvertising} alwaysLabel={t.always} />
      </BottomSheet>
    </>
  );
}

export function ConsentSettingsLink({ className }: { className?: string }) {
  const { language } = useLanguage();
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(CONSENT_SETTINGS_EVENT))}>
      {language === 'kk' ? 'Cookie баптаулары' : 'Настройки cookie'}
    </button>
  );
}

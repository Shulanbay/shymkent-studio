'use client';

import { useMemo, useState } from 'react';
import { SubmitButton } from '@/components/admin/ActionForm';
import { useAdminI18n } from '@/components/admin/i18n/AdminI18nProvider';
import type { MessageKey } from '@/lib/admin-i18n';
import { snippetHosts, type TrackingSettings, type TrackingSnippet } from '@/lib/marketing/tracking';

const inputClass =
  'w-full px-3 py-2 border border-border-light rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-strong font-mono';
const card = 'bg-white border border-border-light rounded-card p-4 md:p-5';

/** Ready-made starting points for codes of platforms without a built-in adapter. */
const PRESETS: { platform: string; name: string; category: TrackingSnippet['category']; hint: MessageKey }[] = [
  { platform: 'ChatGPT Ads', name: 'OpenAI pixel (ChatGPT Ads)', category: 'advertising', hint: 'mk.preset.chatgpt' },
  { platform: 'Yandex Metrica', name: 'Яндекс Метрика', category: 'analytics', hint: 'mk.preset.yandex' },
  { platform: 'LinkedIn', name: 'LinkedIn Insight Tag', category: 'advertising', hint: 'mk.preset.other' },
  { platform: 'Snapchat', name: 'Snap Pixel', category: 'advertising', hint: 'mk.preset.other' },
  { platform: '', name: '', category: 'advertising', hint: 'mk.preset.other' },
];

function Field({ id, label, hint, value, onChange, placeholder }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold">
        {label}
      </label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={inputClass} autoComplete="off" spellCheck={false} />
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </div>
  );
}

function newId() {
  return `s${Math.random().toString(36).slice(2, 10)}`;
}

export function TrackingEditor({ initial, envIds }: { initial: TrackingSettings; envIds: Record<string, string | null> }) {
  const { t } = useAdminI18n();
  const [s, setS] = useState<TrackingSettings>(initial);
  const set = <K extends keyof TrackingSettings>(key: K, value: TrackingSettings[K]) => setS((cur) => ({ ...cur, [key]: value }));
  const envHint = (key: string) => (envIds[key] ? t('mk.fromEnv', { v: envIds[key]! }) : undefined);
  const id = (k: string) => `tr-${k}`;

  const missingHosts = useMemo(() => {
    const allowed = new Set(s.cspHosts.map((h) => h.replace(/^https:\/\//, '')));
    const covered = (host: string) => [...allowed].some((a) => a === host || (a.startsWith('*.') && (host === a.slice(2) || host.endsWith(a.slice(1)))));
    const found = new Set<string>();
    for (const sn of s.snippets) if (sn.enabled) for (const h of snippetHosts(sn.code)) if (!covered(h)) found.add(h);
    return [...found];
  }, [s.snippets, s.cspHosts]);

  const updateSnippet = (i: number, patch: Partial<TrackingSnippet>) => set('snippets', s.snippets.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="space-y-6">
      <input type="hidden" name="payload" value={JSON.stringify(s)} />

      <section className={card} aria-labelledby="mk-google">
        <h2 id="mk-google" className="mb-1 text-lg font-bold">
          Google (Tag Manager · Analytics 4 · Ads)
        </h2>
        <p className="mb-4 text-xs text-text-secondary">{t('mk.google.hint')}</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field id={id('gtm')} label="Google Tag Manager ID" placeholder="GTM-XXXXXXX" value={s.gtmId ?? ''} onChange={(v) => set('gtmId', v)} hint={envHint('NEXT_PUBLIC_GTM_ID')} />
          <Field id={id('ga4')} label="GA4 Measurement ID" placeholder="G-XXXXXXXXXX" value={s.ga4Id ?? ''} onChange={(v) => set('ga4Id', v)} hint={envHint('NEXT_PUBLIC_GA4_MEASUREMENT_ID')} />
          <Field id={id('ads')} label="Google Ads ID" placeholder="AW-123456789" value={s.googleAdsId ?? ''} onChange={(v) => set('googleAdsId', v)} hint={envHint('NEXT_PUBLIC_GOOGLE_ADS_ID')} />
          {(['PURCHASE', 'BOOKING', 'LEAD', 'BEGIN', 'CONTACT'] as const).map((k) => (
            <Field key={k} id={id(`lbl-${k}`)} label={t(`mk.adsLabel.${k}`)} placeholder="AbCdEfGhIj" value={s.googleAdsLabels[k] ?? ''} onChange={(v) => set('googleAdsLabels', { ...s.googleAdsLabels, [k]: v })} />
          ))}
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={s.googleAdsEnhanced} onChange={(e) => set('googleAdsEnhanced', e.target.checked)} /> {t('mk.enhanced')}
          </label>
        </div>
      </section>

      <section className={card} aria-labelledby="mk-pixels">
        <h2 id="mk-pixels" className="mb-1 text-lg font-bold">
          {t('mk.pixels')}
        </h2>
        <p className="mb-4 text-xs text-text-secondary">{t('mk.pixels.hint')}</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field id={id('meta')} label="Meta Pixel ID (Facebook · Instagram · Threads)" placeholder="123456789012345" value={s.metaPixelId ?? ''} onChange={(v) => set('metaPixelId', v)} hint={envHint('NEXT_PUBLIC_META_PIXEL_ID')} />
          <Field id={id('tiktok')} label="TikTok Pixel ID" placeholder="C1234567890ABCDEFGHI" value={s.tiktokPixelId ?? ''} onChange={(v) => set('tiktokPixelId', v)} hint={envHint('NEXT_PUBLIC_TIKTOK_PIXEL_ID')} />
          <Field id={id('reddit')} label="Reddit Pixel ID" placeholder="a2_abcd1234" value={s.redditPixelId ?? ''} onChange={(v) => set('redditPixelId', v)} hint={envHint('NEXT_PUBLIC_REDDIT_PIXEL_ID')} />
          <Field id={id('pinterest')} label="Pinterest Tag ID" placeholder="2612345678901" value={s.pinterestTagId ?? ''} onChange={(v) => set('pinterestTagId', v)} hint={envHint('NEXT_PUBLIC_PINTEREST_TAG_ID')} />
          <Field id={id('x')} label="X (Twitter) Pixel ID" placeholder="oka17" value={s.xPixelId ?? ''} onChange={(v) => set('xPixelId', v)} hint={envHint('NEXT_PUBLIC_X_PIXEL_ID')} />
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold">{t('mk.xEvents')}</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-4">
            {(['VIEW_CONTENT', 'CTA', 'CONTACT', 'LEAD', 'BEGIN_BOOKING', 'BOOKING', 'PURCHASE'] as const).map((k) => (
              <Field key={k} id={id(`x-${k}`)} label={k} placeholder="tw-xxxxx-yyyyy" value={s.xEvents[k] ?? ''} onChange={(v) => set('xEvents', { ...s.xEvents, [k]: v })} />
            ))}
          </div>
        </details>
      </section>

      <section className={card} aria-labelledby="mk-snippets">
        <h2 id="mk-snippets" className="mb-1 text-lg font-bold">
          {t('mk.snippets')}
        </h2>
        <p className="mb-4 text-xs text-text-secondary">{t('mk.snippets.hint')}</p>
        <div className="space-y-4">
          {s.snippets.map((sn, i) => (
            <div key={sn.id} className="rounded-xl border border-border-light p-4" data-testid="snippet">
              <div className="grid gap-3 md:grid-cols-4">
                <div className="md:col-span-2">
                  <label htmlFor={`${sn.id}-name`} className="mb-1 block text-xs font-semibold">
                    {t('mk.sn.name')}
                  </label>
                  <input id={`${sn.id}-name`} value={sn.name} onChange={(e) => updateSnippet(i, { name: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label htmlFor={`${sn.id}-platform`} className="mb-1 block text-xs font-semibold">
                    {t('mk.sn.platform')}
                  </label>
                  <input id={`${sn.id}-platform`} value={sn.platform} onChange={(e) => updateSnippet(i, { platform: e.target.value })} className={inputClass} />
                </div>
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={sn.enabled} onChange={(e) => updateSnippet(i, { enabled: e.target.checked })} /> {t('mk.sn.enabled')}
                </label>
                <div>
                  <label htmlFor={`${sn.id}-place`} className="mb-1 block text-xs font-semibold">
                    {t('mk.sn.placement')}
                  </label>
                  <select id={`${sn.id}-place`} value={sn.placement} onChange={(e) => updateSnippet(i, { placement: e.target.value as TrackingSnippet['placement'] })} className={inputClass}>
                    <option value="head">&lt;head&gt;</option>
                    <option value="body">&lt;/body&gt;</option>
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label htmlFor={`${sn.id}-cat`} className="mb-1 block text-xs font-semibold">
                    {t('mk.sn.consent')}
                  </label>
                  <select id={`${sn.id}-cat`} value={sn.category} onChange={(e) => updateSnippet(i, { category: e.target.value as TrackingSnippet['category'] })} className={inputClass}>
                    <option value="advertising">{t('mk.cat.advertising')}</option>
                    <option value="analytics">{t('mk.cat.analytics')}</option>
                    <option value="necessary">{t('mk.cat.necessary')}</option>
                  </select>
                </div>
                <div className="md:col-span-4">
                  <label htmlFor={`${sn.id}-code`} className="mb-1 block text-xs font-semibold">
                    {t('mk.sn.code')}
                  </label>
                  <textarea
                    id={`${sn.id}-code`}
                    value={sn.code}
                    onChange={(e) => updateSnippet(i, { code: e.target.value })}
                    rows={6}
                    spellCheck={false}
                    placeholder={'<script>…</script>'}
                    className={`${inputClass} text-xs`}
                  />
                </div>
              </div>
              <div className="mt-2 flex justify-end">
                <button type="button" className="text-sm text-red-700 underline underline-offset-2" onClick={() => set('snippets', s.snippets.filter((_, j) => j !== i))}>
                  {t('common.delete')}
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.platform || 'other'}
              type="button"
              className="rounded-xl border border-border-light bg-white px-3 py-2 text-sm font-semibold hover:border-brand"
              onClick={() => set('snippets', [...s.snippets, { id: newId(), name: p.name || t('mk.sn.newName'), platform: p.platform, placement: 'head', category: p.category, code: '', enabled: true }])}
              title={t(p.hint)}
            >
              + {p.platform || t('mk.sn.other')}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-text-secondary">{t('mk.chatgpt.hint')}</p>
      </section>

      <section className={card} aria-labelledby="mk-csp">
        <h2 id="mk-csp" className="mb-1 text-lg font-bold">
          {t('mk.csp')}
        </h2>
        <p className="mb-3 text-xs text-text-secondary">{t('mk.csp.hint')}</p>
        <label htmlFor={id('csp')} className="sr-only">
          {t('mk.csp')}
        </label>
        <textarea
          id={id('csp')}
          rows={4}
          value={s.cspHosts.join('\n')}
          onChange={(e) => set('cspHosts', e.target.value.split(/[\s,]+/).filter(Boolean))}
          placeholder={'mc.yandex.ru\n*.openai.com'}
          className={`${inputClass} text-xs`}
        />
        {missingHosts.length > 0 && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
            {t('mk.csp.missing')} <code className="break-all">{missingHosts.join(', ')}</code>{' '}
            <button type="button" className="font-semibold underline" onClick={() => set('cspHosts', [...s.cspHosts, ...missingHosts])}>
              {t('mk.csp.add')}
            </button>
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="mk-more">
        <h2 id="mk-more" className="mb-3 text-lg font-bold">
          {t('mk.more')}
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <Field
            id={id('params')}
            label={t('mk.clickParams')}
            hint={t('mk.clickParams.hint')}
            value={s.customClickIdParams.join(', ')}
            onChange={(v) => set('customClickIdParams', v.split(/[\s,]+/).filter(Boolean))}
            placeholder="utm_id, li_fat_id"
          />
          <div>
            <label htmlFor={id('mode')} className="mb-1 block text-xs font-semibold">
              Google Consent Mode
            </label>
            <select id={id('mode')} value={s.consentMode ?? ''} onChange={(e) => set('consentMode', (e.target.value || undefined) as TrackingSettings['consentMode'])} className={inputClass}>
              <option value="">{t('mk.mode.default')}</option>
              <option value="basic">{t('dg.modeBasic')}</option>
              <option value="advanced">{t('dg.modeAdvanced')}</option>
            </select>
          </div>
          <label className="flex items-start gap-2 self-end pb-2 text-sm">
            <input type="checkbox" className="mt-1" checked={s.sendHashedUserData} onChange={(e) => set('sendHashedUserData', e.target.checked)} /> {t('mk.hashed')}
          </label>
        </div>
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 border-t border-border-light bg-bg-light/95 px-4 py-3 md:-mx-8 md:px-8">
        <SubmitButton>{t('mk.save')}</SubmitButton>
      </div>
    </div>
  );
}

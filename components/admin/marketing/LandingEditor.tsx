'use client';

import { useId, useMemo, useState } from 'react';
import { SubmitButton } from '@/components/admin/ActionForm';
import { useAdminI18n } from '@/components/admin/i18n/AdminI18nProvider';
import type { MessageKey } from '@/lib/admin-i18n';
import { BLOCK_TYPES, defaultBlock, duplicateTrackingIds, isEmptyBlock, landingPath, type Block, type BlockType, type Cta } from '@/lib/landing/blocks';
import type { TrackingSnippet } from '@/lib/marketing/tracking';

const inputClass =
  'w-full px-3 py-2 border border-border-light rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-strong';
const labelClass = 'mb-1 block text-xs font-semibold';
const card = 'bg-white border border-border-light rounded-card p-4 md:p-5';
const smallBtn = 'rounded-lg border border-border-light bg-white px-2 py-1 text-xs font-semibold hover:border-brand disabled:opacity-40';

export interface LandingDraft {
  title: string;
  slug: string;
  locale: 'ru' | 'kk';
  metaDescription: string;
  isPublished: boolean;
  indexable: boolean;
  blocks: Block[];
  scripts: TrackingSnippet[];
}

/** JSON with sorted keys: detects unsaved edits regardless of key order. */
function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
}

function TextField({ label, value, onChange, placeholder, mono, maxLength, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; maxLength?: number; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} className={`${inputClass} ${mono ? 'font-mono' : ''}`} spellCheck={!mono} />
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </div>
  );
}

function TextArea({ label, value, onChange, rows = 3, maxLength, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows?: number; maxLength?: number; hint?: string; placeholder?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} maxLength={maxLength} placeholder={placeholder} className={inputClass} />
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </div>
  );
}

/** One value per line. */
function LinesField({ label, value, onChange, hint, placeholder }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; placeholder?: string }) {
  const [draft, setText] = useState(value.join('\n'));
  const lines = (v: string) =>
    v
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  // The list changed from outside (item moved or removed): show the new value.
  const text = lines(draft).join('\n') === value.join('\n') ? draft : value.join('\n');
  return (
    <TextArea
      label={label}
      value={text}
      rows={Math.min(8, Math.max(3, value.length + 1))}
      hint={hint}
      placeholder={placeholder}
      onChange={(v) => {
        setText(v);
        onChange(lines(v));
      }}
    />
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

/** Generic list of objects with add / remove / move. */
function ItemList<T>({ items, onChange, max, make, render, addLabel }: { items: T[]; onChange: (v: T[]) => void; max: number; make: () => T; render: (item: T, set: (patch: Partial<T>) => void, index: number) => React.ReactNode; addLabel: string }) {
  const { t } = useAdminI18n();
  const move = (i: number, d: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="rounded-xl border border-border-light bg-bg-light/40 p-3">
          {render(item, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))), i)}
          <div className="mt-2 flex justify-end gap-1">
            <button type="button" className={smallBtn} disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('le.moveUp')}>
              ↑
            </button>
            <button type="button" className={smallBtn} disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={t('le.moveDown')}>
              ↓
            </button>
            <button type="button" className={`${smallBtn} text-red-700`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              {t('common.delete')}
            </button>
          </div>
        </div>
      ))}
      {items.length < max && (
        <button type="button" className={smallBtn} onClick={() => onChange([...items, make()])}>
          + {addLabel}
        </button>
      )}
    </div>
  );
}

function CtaFields({ cta, set }: { cta: Cta; set: (patch: Partial<Cta>) => void }) {
  const { t } = useAdminI18n();
  const id = useId();
  return (
    <div className="grid gap-2 md:grid-cols-4">
      <TextField label={t('le.cta.label')} value={cta.label} onChange={(v) => set({ label: v })} maxLength={60} />
      <TextField label={t('le.cta.href')} value={cta.href} onChange={(v) => set({ href: v })} mono placeholder="/book · https://wa.me/… · #form" />
      <TextField label={t('le.cta.trackingId')} value={cta.trackingId} onChange={(v) => set({ trackingId: v.toLowerCase() })} mono placeholder="hero-book" />
      <div>
        <label htmlFor={id} className={labelClass}>
          {t('le.cta.style')}
        </label>
        <select id={id} value={cta.style} onChange={(e) => set({ style: e.target.value as Cta['style'] })} className={inputClass}>
          <option value="primary">{t('le.cta.primary')}</option>
          <option value="secondary">{t('le.cta.secondary')}</option>
        </select>
      </div>
    </div>
  );
}

function CtaList({ ctas, onChange, max, prefix, locale }: { ctas: Cta[]; onChange: (v: Cta[]) => void; max: number; prefix: string; locale: 'ru' | 'kk' }) {
  const { t } = useAdminI18n();
  return (
    <div>
      <p className={labelClass}>{t('le.buttons')}</p>
      <ItemList
        items={ctas}
        onChange={onChange}
        max={max}
        addLabel={t('le.addButton')}
        make={() => ({ label: locale === 'kk' ? 'Жазылу' : 'Записаться', href: locale === 'kk' ? '/kk/book' : '/book', trackingId: `${prefix}-${ctas.length + 1}`, style: (ctas.length ? 'secondary' : 'primary') as Cta['style'] })}
        render={(c, set) => <CtaFields cta={c} set={set} />}
      />
    </div>
  );
}

/** Accepts an id or any YouTube link and keeps the 11-character id. */
function youtubeId(v: string): string {
  const m = v.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : v.trim();
}

function BlockFields({ block, set, images, locale }: { block: Block; set: (b: Block) => void; images: string[]; locale: 'ru' | 'kk' }) {
  const { t } = useAdminI18n();
  // Each case narrows `block`; `patch` keeps the type of that case.
  const patch = <B extends Block>(b: B, p: Partial<B>) => set({ ...b, ...p });
  const heading = (b: Block & { heading: string }) => <TextField label={t('le.f.heading')} value={b.heading} onChange={(v) => patch(b, { heading: v })} maxLength={140} />;

  switch (block.type) {
    case 'hero':
      return (
        <div className="space-y-3">
          {heading(block)}
          <TextArea label={t('le.f.subheading')} value={block.subheading} onChange={(v) => patch(block, { subheading: v })} maxLength={400} />
          <ImageField label={t('le.f.image')} value={block.image} onChange={(v) => patch(block, { image: v })} images={images} />
          <CtaList ctas={block.ctas} onChange={(v) => patch(block, { ctas: v })} max={2} prefix="hero" locale={locale} />
        </div>
      );
    case 'packages':
      return (
        <div className="space-y-3">
          {heading(block)}
          <TextArea label={t('le.f.subheading')} value={block.subheading} onChange={(v) => patch(block, { subheading: v })} maxLength={400} />
          <div className="flex flex-wrap gap-4 text-sm">
            {(['catalog', 'custom'] as const).map((src) => (
              <label key={src} className="flex items-center gap-2">
                <input type="radio" checked={block.source === src} onChange={() => patch(block, { source: src })} /> {t(`le.src.${src}`)}
              </label>
            ))}
          </div>
          {block.source === 'catalog' ? (
            <p className="text-xs text-text-secondary">{t('le.src.catalogHint')}</p>
          ) : (
            <ItemList
              items={block.items}
              onChange={(v) => patch(block, { items: v })}
              max={6}
              addLabel={t('le.addPackage')}
              make={() => ({ name: '', price: '', duration: '', features: [], highlight: false })}
              render={(it, setIt, i) => (
                <div className="space-y-2">
                  <div className="grid gap-2 md:grid-cols-3">
                    <TextField label={t('le.f.name')} value={it.name} onChange={(v) => setIt({ name: v })} maxLength={80} />
                    <TextField label={t('le.f.price')} value={it.price} onChange={(v) => setIt({ price: v })} placeholder="15 000 ₸" maxLength={40} />
                    <TextField label={t('le.f.duration')} value={it.duration} onChange={(v) => setIt({ duration: v })} placeholder="1 час" maxLength={60} />
                  </div>
                  <LinesField label={t('le.f.features')} value={it.features} onChange={(v) => setIt({ features: v })} hint={t('le.onePerLine')} />
                  <Check label={t('le.f.highlight')} checked={it.highlight} onChange={(v) => setIt({ highlight: v })} />
                  <Check
                    label={t('le.f.withButton')}
                    checked={Boolean(it.cta)}
                    onChange={(v) =>
                      setIt({ cta: v ? { label: locale === 'kk' ? 'Таңдау' : 'Выбрать', href: locale === 'kk' ? '/kk/book' : '/book', trackingId: `package-${i + 1}`, style: 'primary' } : undefined })
                    }
                  />
                  {it.cta && <CtaFields cta={it.cta} set={(p) => setIt({ cta: { ...it.cta!, ...p } })} />}
                </div>
              )}
            />
          )}
        </div>
      );
    case 'rooms':
      return (
        <div className="space-y-3">
          {heading(block)}
          <TextArea label={t('le.f.subheading')} value={block.subheading} onChange={(v) => patch(block, { subheading: v })} maxLength={400} />
          <LinesField label={t('le.f.equipment')} value={block.equipment} onChange={(v) => patch(block, { equipment: v })} hint={t('le.onePerLine')} placeholder={'Shure SM7B ×4\nRØDECaster Pro II'} />
          <p className="text-xs text-text-secondary">{t('le.roomsHint')}</p>
        </div>
      );
    case 'gallery':
      return (
        <div className="space-y-3">
          {heading(block)}
          <p className={labelClass}>{t('le.f.images')}</p>
          <ItemList
            items={block.images}
            onChange={(v) => patch(block, { images: v })}
            max={24}
            addLabel={t('le.addImage')}
            make={() => ({ src: '', alt: '' })}
            render={(it, setIt) => (
              <div className="grid gap-2 md:grid-cols-2">
                <ImageField label={t('le.f.image')} value={it.src} onChange={(v) => setIt({ src: v })} images={images} />
                <TextField label={t('le.f.alt')} value={it.alt} onChange={(v) => setIt({ alt: v })} maxLength={140} />
              </div>
            )}
          />
          <LinesField label={t('le.f.videos')} value={block.videos} onChange={(v) => patch(block, { videos: v.map(youtubeId) })} hint={t('le.videosHint')} placeholder="https://youtu.be/…" />
        </div>
      );
    case 'reviews':
      return (
        <div className="space-y-3">
          {heading(block)}
          <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{t('le.reviewsHint')}</p>
          <ItemList
            items={block.items}
            onChange={(v) => patch(block, { items: v })}
            max={12}
            addLabel={t('le.addReview')}
            make={() => ({ author: '', text: '', source: '' })}
            render={(it, setIt) => (
              <div className="space-y-2">
                <div className="grid gap-2 md:grid-cols-2">
                  <TextField label={t('le.f.author')} value={it.author} onChange={(v) => setIt({ author: v })} maxLength={80} />
                  <TextField label={t('le.f.source')} value={it.source} onChange={(v) => setIt({ source: v })} placeholder="2GIS · Google · Instagram" maxLength={80} />
                </div>
                <TextArea label={t('le.f.reviewText')} value={it.text} onChange={(v) => setIt({ text: v })} maxLength={800} />
              </div>
            )}
          />
        </div>
      );
    case 'faq':
      return (
        <div className="space-y-3">
          {heading(block)}
          <ItemList
            items={block.items}
            onChange={(v) => patch(block, { items: v })}
            max={20}
            addLabel={t('le.addQuestion')}
            make={() => ({ q: '', a: '' })}
            render={(it, setIt) => (
              <div className="space-y-2">
                <TextField label={t('le.f.question')} value={it.q} onChange={(v) => setIt({ q: v })} maxLength={200} />
                <TextArea label={t('le.f.answer')} value={it.a} onChange={(v) => setIt({ a: v })} maxLength={1500} />
              </div>
            )}
          />
        </div>
      );
    case 'form':
      return (
        <div className="space-y-3">
          {heading(block)}
          <TextArea label={t('le.f.text')} value={block.text} onChange={(v) => patch(block, { text: v })} maxLength={500} />
          <div className="grid gap-2 md:grid-cols-2">
            <TextField label={t('le.f.buttonLabel')} value={block.buttonLabel} onChange={(v) => patch(block, { buttonLabel: v })} maxLength={60} />
            <TextField label={t('le.f.successText')} value={block.successText} onChange={(v) => patch(block, { successText: v })} maxLength={300} />
          </div>
          <div className="flex flex-wrap gap-4">
            <Check label={t('le.f.showEmail')} checked={block.showEmail} onChange={(v) => patch(block, { showEmail: v })} />
            <Check label={t('le.f.showComment')} checked={block.showComment} onChange={(v) => patch(block, { showComment: v })} />
            <Check label={t('le.f.whatsapp')} checked={block.whatsappButton} onChange={(v) => patch(block, { whatsappButton: v })} />
            <Check label={t('le.f.telegram')} checked={block.telegramButton} onChange={(v) => patch(block, { telegramButton: v })} />
          </div>
          <p className="text-xs text-text-secondary">{t('le.formHint')}</p>
        </div>
      );
    case 'text':
      return (
        <div className="space-y-3">
          {heading(block)}
          <TextArea label={t('le.f.body')} value={block.body} onChange={(v) => patch(block, { body: v })} rows={8} maxLength={5000} hint={t('le.bodyHint')} />
        </div>
      );
    case 'cta':
      return (
        <div className="space-y-3">
          {heading(block)}
          <TextArea label={t('le.f.text')} value={block.text} onChange={(v) => patch(block, { text: v })} maxLength={400} />
          <CtaList ctas={block.ctas} onChange={(v) => patch(block, { ctas: v })} max={3} prefix="cta" locale={locale} />
        </div>
      );
  }
}

function ImageField({ label, value, onChange, images }: { label: string; value: string; onChange: (v: string) => void; images: string[] }) {
  const { t } = useAdminI18n();
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input id={id} list={`${id}-list`} value={value} onChange={(e) => onChange(e.target.value)} placeholder="/images/rooms/large.jpg" className={`${inputClass} font-mono`} spellCheck={false} />
        {/* eslint-disable-next-line @next/next/no-img-element -- small preview of an arbitrary path */}
        {value && <img src={value} alt="" className="h-10 w-14 flex-none rounded object-cover" />}
      </div>
      <datalist id={`${id}-list`}>
        {images.map((src) => (
          <option key={src} value={src} />
        ))}
      </datalist>
      <p className="mt-1 text-xs text-text-secondary">{t('le.imageHint')}</p>
    </div>
  );
}

const BLOCK_LABEL: Record<BlockType, MessageKey> = {
  hero: 'le.block.hero',
  packages: 'le.block.packages',
  rooms: 'le.block.rooms',
  gallery: 'le.block.gallery',
  reviews: 'le.block.reviews',
  faq: 'le.block.faq',
  form: 'le.block.form',
  text: 'le.block.text',
  cta: 'le.block.cta',
};

export function LandingEditor({ id, initial, images, siteUrl }: { id: string; initial: LandingDraft; images: string[]; siteUrl: string }) {
  const { t } = useAdminI18n();
  const [d, setD] = useState<LandingDraft>(initial);
  const [open, setOpen] = useState<string | null>(initial.blocks[0]?.id ?? null);
  const [addType, setAddType] = useState<BlockType>('text');
  const set = <K extends keyof LandingDraft>(k: K, v: LandingDraft[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const setBlock = (i: number, b: Block) => set('blocks', d.blocks.map((x, j) => (j === i ? b : x)));
  const dup = useMemo(() => duplicateTrackingIds(d.blocks), [d.blocks]);
  const path = landingPath(initial.slug, initial.locale);
  const previewPath = `${initial.locale === 'kk' ? '/kk' : ''}/lp-preview/${id}`;
  const dirty = stable(d) !== stable(initial);

  const moveBlock = (i: number, delta: number) => {
    const next = [...d.blocks];
    const [x] = next.splice(i, 1);
    next.splice(i + delta, 0, x);
    set('blocks', next);
  };

  return (
    <div className="space-y-6">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="payload" value={JSON.stringify(d)} />

      <section className={card} aria-labelledby="le-meta">
        <h2 id="le-meta" className="mb-3 text-lg font-bold">
          {t('le.meta')}
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          <TextField label={t('le.title')} value={d.title} onChange={(v) => set('title', v)} maxLength={120} hint={t('le.titleHint')} />
          <TextField label={t('le.slug')} value={d.slug} onChange={(v) => set('slug', v.toLowerCase())} mono hint={`${siteUrl}${landingPath(d.slug || '…', d.locale)}`} />
          <div className="md:col-span-2">
            <TextArea label={t('le.metaDescription')} value={d.metaDescription} onChange={(v) => set('metaDescription', v)} maxLength={300} rows={2} hint={t('le.metaHint', { n: String(d.metaDescription.length) })} />
          </div>
          <div>
            <label htmlFor="le-locale-edit" className={labelClass}>
              {t('le.locale')}
            </label>
            <select id="le-locale-edit" value={d.locale} onChange={(e) => set('locale', e.target.value === 'kk' ? 'kk' : 'ru')} className={inputClass}>
              <option value="ru">Русский</option>
              <option value="kk">Қазақша</option>
            </select>
          </div>
          <div className="flex flex-col justify-end gap-2">
            <Check label={t('le.isPublished')} checked={d.isPublished} onChange={(v) => set('isPublished', v)} />
            <Check label={t('le.indexable')} checked={d.indexable} onChange={(v) => set('indexable', v)} />
          </div>
        </div>
        <p className="mt-2 text-xs text-text-secondary">{t('le.indexHint')}</p>
      </section>

      <section aria-labelledby="le-blocks" className="space-y-3">
        <h2 id="le-blocks" className="text-lg font-bold">
          {t('le.blocks')} <span className="text-sm font-normal text-text-secondary">({d.blocks.length}/30)</span>
        </h2>
        {dup.length > 0 && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {t('rule.duplicateButtonIds', { ids: dup.join(', ') })}
          </p>
        )}
        {d.blocks.map((b, i) => {
          const isOpen = open === b.id;
          const summary = 'heading' in b && b.heading ? b.heading : '';
          return (
            <div key={b.id} className={card} data-testid="landing-block">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : b.id)}>
                  <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {i + 1}. {t(BLOCK_LABEL[b.type])}
                  </span>
                  <span className="block truncate font-semibold">{summary || '—'}</span>
                  {isEmptyBlock(b) && <span className="mt-0.5 block text-xs text-amber-800">{t('le.emptyBlock')}</span>}
                </button>
                <div className="flex gap-1">
                  <button type="button" className={smallBtn} disabled={i === 0} onClick={() => moveBlock(i, -1)} aria-label={t('le.moveUp')}>
                    ↑
                  </button>
                  <button type="button" className={smallBtn} disabled={i === d.blocks.length - 1} onClick={() => moveBlock(i, 1)} aria-label={t('le.moveDown')}>
                    ↓
                  </button>
                  <button
                    type="button"
                    className={`${smallBtn} text-red-700`}
                    onClick={() => {
                      if (window.confirm(t('le.deleteBlockConfirm'))) set('blocks', d.blocks.filter((_, j) => j !== i));
                    }}
                  >
                    {t('common.delete')}
                  </button>
                </div>
              </div>
              {isOpen && (
                <div className="mt-4 border-t border-border-light pt-4">
                  <BlockFields block={b} set={(nb) => setBlock(i, nb)} images={images} locale={d.locale} />
                </div>
              )}
            </div>
          );
        })}
        {d.blocks.length < 30 && (
          <div className={`${card} flex flex-wrap items-end gap-2`}>
            <div>
              <label htmlFor="le-add-type" className={labelClass}>
                {t('le.addBlock')}
              </label>
              <select id="le-add-type" value={addType} onChange={(e) => setAddType(e.target.value as BlockType)} className={inputClass}>
                {BLOCK_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {t(BLOCK_LABEL[bt])}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="rounded-xl border border-border-light bg-white px-4 py-2 text-sm font-semibold hover:border-brand"
              onClick={() => {
                const nb = defaultBlock(addType, d.locale);
                set('blocks', [...d.blocks, nb]);
                setOpen(nb.id);
              }}
            >
              + {t('le.add')}
            </button>
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="le-scripts">
        <h2 id="le-scripts" className="mb-1 text-lg font-bold">
          {t('le.scripts')}
        </h2>
        <p className="mb-3 text-xs text-text-secondary">{t('le.scriptsHint')}</p>
        <ItemList
          items={d.scripts}
          onChange={(v) => set('scripts', v)}
          max={10}
          addLabel={t('le.addScript')}
          make={(): TrackingSnippet => ({ id: `p${Math.random().toString(36).slice(2, 10)}`, name: t('mk.sn.newName'), platform: '', placement: 'head', category: 'advertising', code: '', enabled: true })}
          render={(sn, setSn) => (
            <div className="space-y-2">
              <div className="grid gap-2 md:grid-cols-4">
                <TextField label={t('mk.sn.name')} value={sn.name} onChange={(v) => setSn({ name: v })} maxLength={80} />
                <TextField label={t('mk.sn.platform')} value={sn.platform} onChange={(v) => setSn({ platform: v })} maxLength={40} />
                <SelectField
                  label={t('mk.sn.placement')}
                  value={sn.placement}
                  onChange={(v) => setSn({ placement: v as TrackingSnippet['placement'] })}
                  options={[
                    ['head', '<head>'],
                    ['body', '</body>'],
                  ]}
                />
                <SelectField
                  label={t('mk.sn.consent')}
                  value={sn.category}
                  onChange={(v) => setSn({ category: v as TrackingSnippet['category'] })}
                  options={[
                    ['advertising', t('mk.cat.advertising')],
                    ['analytics', t('mk.cat.analytics')],
                    ['necessary', t('mk.cat.necessary')],
                  ]}
                />
              </div>
              <TextArea label={t('mk.sn.code')} value={sn.code} onChange={(v) => setSn({ code: v })} rows={5} maxLength={20000} placeholder="<script>…</script>" />
              <Check label={t('mk.sn.enabled')} checked={sn.enabled} onChange={(v) => setSn({ enabled: v })} />
            </div>
          )}
        />
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-border-light bg-bg-light/95 px-4 py-3 md:-mx-8 md:px-8">
        <SubmitButton>{t('le.save')}</SubmitButton>
        <a href={previewPath} target="_blank" rel="noopener" className="text-sm font-semibold underline underline-offset-2">
          {t('le.preview')}
        </a>
        {initial.isPublished && (
          <a href={path} target="_blank" rel="noopener" className="text-sm font-semibold underline underline-offset-2">
            {t('le.open')}
          </a>
        )}
        {dirty && <span className="text-xs text-amber-800">{t('le.unsaved')}</span>}
      </div>
    </div>
  );
}

function SelectField({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { canOwnRoute } from '@/lib/admin/operations-routing';
import { OPERATIONS_ROUTES } from '@/lib/settings-schema';
import { hasPermission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { getGoogleConnectionStatus, isGoogleOAuthConfigured } from '@/lib/integrations/google';
import { policyTexts } from '@/lib/policy';
import { getCancellationPolicy, getCrmOptions, getOperationsRouting, getIntegrationSwitches, getReminderRules, getStudioContacts, getWorkingHours } from '@/lib/settings';
import {
  updateCancellationPolicyAction,
  updateContactsAction,
  updateCrmOptionsAction,
  updateOperationsRoutingAction,
  updateIntegrationSwitchesAction,
  updateRemindersAction,
  updateWorkingHoursAction,
} from './actions';
import { exceptionsToText } from '@/lib/admin/working-hours-form';
import { getAdminI18n } from '@/lib/admin-i18n/server';
import type { MessageKey } from '@/lib/admin-i18n';

export async function generateMetadata() {
  const { t } = await getAdminI18n();
  return { title: t('nav.settings') };
}

const DAY_NAMES: Record<string, MessageKey> = {
  '1': 'st.ponedelnik',
  '2': 'st.vtornik',
  '3': 'st.sreda',
  '4': 'st.chetverg',
  '5': 'st.pyatnitsa',
  '6': 'st.subbota',
  '7': 'st.voskresene',
};

const GOOGLE_MESSAGES: Record<string, { text: MessageKey; ok: boolean }> = {
  connected: { text: 'st.googleCalendarPodklyuchen', ok: true },
  denied: { text: 'st.dostupKGoogle', ok: false },
  invalid_state: { text: 'st.sessiyaPodklyucheniyaUstarel', ok: false },
  no_refresh_token: {
    text: 'st.googleNeVydal',
    ok: false,
  },
  not_configured: { text: 'st.neZadanyGoogle', ok: false },
  error: { text: 'st.neUdalosPodklyuchit', ok: false },
};

const inputClass =
  'w-full px-3 py-2 border border-border-light rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-strong disabled:bg-bg-light';

export default async function SettingsPage(props: { searchParams: Promise<{ google?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requirePermission('settings:view');
  const { t, f: fmt } = await getAdminI18n();
  const canEdit = hasPermission(user.role, 'settings:manage');
  const canManageIntegrations = hasPermission(user.role, 'integrations:manage');

  const [policy, hours, rooms, services, contacts, reminders, crmOptions, switches, routing, staff] = await Promise.all([
    getCancellationPolicy(prisma),
    getWorkingHours(prisma),
    prisma.room.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.service.findMany({ orderBy: { sortOrder: 'asc' } }),
    getStudioContacts(prisma),
    getReminderRules(prisma),
    getCrmOptions(prisma),
    getIntegrationSwitches(prisma),
    getOperationsRouting(prisma),
    prisma.user.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, role: true, active: true } }),
  ]);
  const google = canManageIntegrations ? await getGoogleConnectionStatus() : null;
  const googleMessage = searchParams.google ? GOOGLE_MESSAGES[searchParams.google] : undefined;
  const preview = policyTexts(policy, 'ru');

  const fields: { name: keyof typeof policy; label: string; max: number }[] = [
    { name: 'fullRefundHours', label: t('st.polnyyVozvratEsli'), max: 720 },
    { name: 'partialRefundHours', label: t('st.chastichnyyVozvratEsli'), max: 720 },
    { name: 'partialRefundPercent', label: t('st.razmerChastichnogoVozvrata'), max: 100 },
    { name: 'freeReschedules', label: t('st.besplatnyhPerenosov'), max: 10 },
    { name: 'rescheduleMinHours', label: t('st.besplatnyyPerenosEsli'), max: 720 },
  ];

  return (
    <div className="space-y-8 max-w-4xl">
      <h1 className="text-2xl md:text-3xl font-bold">{t('nav.settings')}</h1>

      <section aria-labelledby="policy-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="policy-heading" className="text-lg font-bold mb-1">
          {t('st.pravilaOtmenyI')}
        </h2>
        <p className="text-sm text-text-secondary mb-4">
          {t('st.policyNote')}
        </p>
        <ActionForm action={updateCancellationPolicyAction} className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4 items-end">
            {fields.map((field) => (
              <div key={field.name}>
                <label htmlFor={field.name} className="block text-xs font-semibold mb-1">
                  {field.label}
                </label>
                <input
                  id={field.name}
                  name={field.name}
                  type="number"
                  min={0}
                  max={field.max}
                  step={1}
                  required
                  defaultValue={policy[field.name]}
                  disabled={!canEdit}
                  className={inputClass}
                />
              </div>
            ))}
          </div>
          <div className="bg-bg-light rounded-xl p-4 text-sm text-text-secondary">
            <p className="font-semibold text-text-primary mb-1">{t('st.kakEtoVidyat')}</p>
            <p>{preview.summary}</p>
          </div>
          {canEdit && <SubmitButton>{t('st.sohranitPravila')}</SubmitButton>}
        </ActionForm>
      </section>

      <section aria-labelledby="hours-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="hours-heading" className="text-lg font-bold mb-1">
          {t('st.rabocheeVremyaI')}
        </h2>
        <p className="text-sm text-text-secondary mb-4">
          {t('st.hoursNote', { tz: hours.timeZone })}
        </p>
        <ActionForm action={updateWorkingHoursAction} className="space-y-5">
          <fieldset>
            <legend className="text-xs font-semibold mb-2">{t('st.dniNedeli')}</legend>
            <div className="space-y-2">
              {Object.entries(DAY_NAMES).map(([key, nameKey]) => {
                const name = t(nameKey);
                const day = hours.days[key as keyof typeof hours.days];
                return (
                  <div key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center text-sm">
                    <span className="col-span-3 sm:col-span-1 font-medium sm:font-normal">{name}</span>
                    <label className="sr-only" htmlFor={`open-${key}`}>
                      {t('st.opens', { day: name })}
                    </label>
                    <input id={`open-${key}`} name={`open-${key}`} type="time" step={300} defaultValue={day?.open ?? '10:00'} disabled={!canEdit} className={inputClass} />
                    <label className="sr-only" htmlFor={`close-${key}`}>
                      {t('st.closes', { day: name })}
                    </label>
                    <input id={`close-${key}`} name={`close-${key}`} type="time" step={300} defaultValue={day?.close ?? '22:00'} disabled={!canEdit} className={inputClass} />
                    <label className="flex items-center gap-1 text-xs whitespace-nowrap">
                      <input type="checkbox" name={`closed-${key}`} defaultChecked={!day} disabled={!canEdit} /> {t('st.dayOff')}
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
            {[
              ['slotStepMinutes', t('st.shagSlotovMin'), hours.slotStepMinutes],
              ['minLeadMinutes', t('st.zapisNeRanshe'), hours.minLeadMinutes],
              ['maxAdvanceDays', t('st.zapisNeDalshe'), hours.maxAdvanceDays],
              ['tourDurationMinutes', t('st.dlitelnostTuraMin'), hours.tour.durationMinutes],
              ['tourSlotStepMinutes', t('st.shagSlotovTura'), hours.tour.slotStepMinutes],
            ].map(([name, label, value]) => (
              <div key={String(name)}>
                <label htmlFor={String(name)} className="block text-xs font-semibold mb-1">
                  {label}
                </label>
                <input id={String(name)} name={String(name)} type="number" min={0} step={1} required defaultValue={Number(value)} disabled={!canEdit} className={inputClass} />
              </div>
            ))}
          </div>
          <div>
            <label htmlFor="exceptions" className="block text-xs font-semibold mb-1">
              {t('st.exceptions')}
            </label>
            <textarea id="exceptions" name="exceptions" rows={4} defaultValue={exceptionsToText(hours.exceptions)} disabled={!canEdit} className={`${inputClass} font-mono`} />
          </div>
          {canEdit && <SubmitButton>{t('st.sohranitRabocheeVremya')}</SubmitButton>}
        </ActionForm>
      </section>

      <section aria-labelledby="catalog-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="catalog-heading" className="text-lg font-bold mb-1">
          {t('st.komnatyTarifyI')}
        </h2>
        <p className="text-sm text-text-secondary mb-3">
          {t('st.activeCatalog', { r: rooms.filter((r) => r.active).length, s: services.filter((s) => s.active).length })}
        </p>
        <a href="/admin/settings/catalog" className="text-sm font-semibold text-brand-ink hover:underline">
          {t('st.upravlyatKatalogom')}
        </a>
      </section>

      <section aria-labelledby="contacts-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="contacts-heading" className="text-lg font-bold mb-1">
          {t('st.kontaktyStudii')}
        </h2>
        <p className="text-sm text-text-secondary mb-4">
          {t('st.contactsNote')}
        </p>
        <ActionForm action={updateContactsAction} className="grid sm:grid-cols-2 gap-3 items-end">
          {(
            [
              ['studioName', t('st.nazvanieStudii'), contacts.studioName, 'text'],
              ['email', 'Email', contacts.email, 'email'],
              ['phone', t('st.telefonDlyaPokaza'), contacts.phone, 'tel'],
              ['whatsapp', t('st.whatsappTsifryS'), contacts.whatsapp, 'text'],
              ['instagram', t('st.instagramImyaAkkaunta'), contacts.instagram, 'text'],
              ['telegram', t('st.telegram'), contacts.telegram ?? '', 'text'],
              ['city', t('st.gorod'), contacts.city, 'text'],
              ['address', t('st.adresNaRusskom'), contacts.address, 'text'],
              ['addressKk', t('st.adresNaKazahskom'), contacts.addressKk, 'text'],
              ['mapUrl', t('st.ssylkaNaKartu'), contacts.mapUrl, 'url'],
              ['openingDate', t('st.dataOtkrytiyaObyavlenie'), contacts.openingDate, 'date'],
            ] as const
          ).map(([name, label, value, type]) => (
            <div key={name}>
              <label htmlFor={`c-${name}`} className="block text-xs font-semibold mb-1">
                {label}
              </label>
              <input id={`c-${name}`} name={name} type={type} defaultValue={value} disabled={!canEdit} maxLength={200} className={inputClass} />
            </div>
          ))}
          {canEdit && (
            <div>
              <SubmitButton>{t('st.sohranitKontakty')}</SubmitButton>
            </div>
          )}
        </ActionForm>
      </section>

      <section aria-labelledby="reminders-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="reminders-heading" className="text-lg font-bold mb-1">
          {t('st.napominaniyaILidy')}
        </h2>
        <p className="text-sm text-text-secondary mb-4">{t('st.napominaniyaOtpravlyayutsyaK')}</p>
        <ActionForm action={updateRemindersAction} className="flex flex-wrap items-end gap-4 mb-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="booking24h" defaultChecked={reminders.booking24h} disabled={!canEdit} /> {t('st.r24')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="booking2h" defaultChecked={reminders.booking2h} disabled={!canEdit} /> {t('st.r2')}
          </label>
          <div>
            <label htmlFor="tourHoursBefore" className="block text-xs font-semibold mb-1">
              {t('st.tourReminder')}
            </label>
            <input id="tourHoursBefore" name="tourHoursBefore" type="number" min={0} max={72} defaultValue={reminders.tourHoursBefore} disabled={!canEdit} className={inputClass} />
          </div>
          {canEdit && <SubmitButton variant="secondary">{t('st.sohranit')}</SubmitButton>}
        </ActionForm>
        <ActionForm action={updateCrmOptionsAction} className="flex flex-wrap items-center gap-4 border-t border-border-light pt-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="autoLeadFromBooking" defaultChecked={crmOptions.autoLeadFromBooking} disabled={!canEdit} /> {t('st.autoLead')}
          </label>
          {canEdit && <SubmitButton variant="secondary">{t('st.sohranit')}</SubmitButton>}
        </ActionForm>
      </section>

      <section aria-labelledby="routing-heading" className="bg-white border border-border-light rounded-card p-5">
        <h2 id="routing-heading" className="text-lg font-bold mb-1">{t('ops.routingTitle')}</h2>
        <p className="text-sm text-text-secondary mb-4">{t('ops.routingNote')}</p>
        <ActionForm action={updateOperationsRoutingAction} className="grid sm:grid-cols-2 gap-4">
          {OPERATIONS_ROUTES.map((route) => (
            <div key={route}>
              <label htmlFor={route} className="block text-xs font-semibold mb-1">{t(`ops.${route}`)}</label>
              <select id={route} name={route} defaultValue={routing[route] ?? ''} disabled={!canEdit} className={inputClass}>
                <option value="">{t('ops.unassignedQueue')}</option>
                {staff.filter((u) => canOwnRoute(u, route)).map((u) => <option key={u.id} value={u.id}>{u.name} · {t(`role.${u.role}`)}</option>)}
              </select>
            </div>
          ))}
          <div>
            <label htmlFor="followupMinutes" className="block text-xs font-semibold mb-1">{t('ops.followupMinutes')}</label>
            <input id="followupMinutes" name="followupMinutes" type="number" min={15} max={10080} defaultValue={routing.followupMinutes} disabled={!canEdit} className={inputClass} />
          </div>
          {canEdit && <div className="sm:col-span-2"><SubmitButton>{t('common.save')}</SubmitButton></div>}
        </ActionForm>
      </section>

      {canManageIntegrations && google && (
        <section aria-labelledby="integrations-heading" className="bg-white border border-border-light rounded-card p-5">
          <h2 id="integrations-heading" className="text-lg font-bold mb-1">
            {t('st.integratsii')}
          </h2>
          <p className="text-sm text-text-secondary mb-4">{t('st.dostupnoTolkoVladeltsu')}</p>
          {googleMessage && (
            <p role="status" className={`text-sm mb-4 ${googleMessage.ok ? 'text-green-700' : 'text-red-700'}`}>
              {t(googleMessage.text)}
            </p>
          )}
          <ActionForm action={updateIntegrationSwitchesAction} className="flex flex-wrap items-center gap-4 mb-4 pb-4 border-b border-border-light">
            <span className="text-sm font-semibold">{t('st.vklyucheny')}</span>
            {(
              [
                ['email', t('st.emailUvedomleniya'), switches.email],
                ['calendar', 'Google Calendar', switches.calendar],
                ['sheets', 'Google Sheets', switches.sheets],
              ] as const
            ).map(([name, label, on]) => (
              <label key={name} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name={name} defaultChecked={on} /> {label}
              </label>
            ))}
            <SubmitButton variant="secondary">{t('st.sohranit')}</SubmitButton>
            <p className="w-full text-xs text-text-secondary">
              {t('st.integratsiyaRabotaetTolko')}
            </p>
          </ActionForm>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm">
              <p className="font-semibold">Google Calendar</p>
              <p className="text-text-secondary">
                {google.source === 'database' && t('st.connectedAt', { d: fmt.dateTime(google.connectedAt ? new Date(google.connectedAt) : null) })}
                {google.source === 'env' && t('st.ispolzuetsyaTokenIz')}
                {google.source === 'none' && t('st.nePodklyuchen')}
              </p>
            </div>
            {isGoogleOAuthConfigured() ? (
              // Plain link: the OAuth flow is a full-page redirect to Google.
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a href="/api/auth/login" className="px-4 py-2 rounded-xl text-sm font-semibold border border-border-light hover:border-brand">
                {google.source === 'none' ? t('st.podklyuchit') : t('st.perepodklyuchit')}
              </a>
            ) : (
              <p className="text-sm text-text-secondary">{t('st.zadayteGoogleClient')}</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

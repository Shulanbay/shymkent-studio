import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { Badge, Field, inputClass } from '@/components/admin/ui';
import { PAYMENT_METHODS } from '@/lib/admin/payments';
import {
  cardCheckAction,
  cardLinkAction,
  cardRefundAction,
  paymentLinkAction,
  recordPaymentAction,
  refundAction,
  reverseAction,
  settlePaymentAction,
} from '@/app/admin/(panel)/payments/actions';
import { labelOf } from '@/lib/admin-i18n/labels';
import { getAdminI18n } from '@/lib/admin-i18n/server';

interface Entry {
  id: string;
  kind: 'PAYMENT' | 'REFUND' | 'REVERSAL';
  amount: number;
  signedAmount: number;
  method: 'KASPI' | 'BANK_TRANSFER' | 'CASH' | 'OTHER' | 'CARD';
  provider: string;
  providerTransactionId: string | null;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  reference: string | null;
  note: string | null;
  proofUrl: string | null;
  paidAt: Date | null;
  createdAt: Date;
  reversesId: string | null;
  reversedBy: { id: string } | null;
  recordedBy: { name: string } | null;
}

interface Props {
  booking: {
    id: string;
    status: string;
    totalAmount: number;
    paidAmount: number;
    paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED';
    paymentLinkUrl: string | null;
    refundAmount: number | null;
  };
  payments: Entry[];
  can: { view: boolean; record: boolean; adjust: boolean };
  hasClientEmail: boolean;
  /** Halyk ePay payment page for this booking; null when card payments are not connected. */
  cardPayUrl: string | null;
}

const STATUS_STYLE: Record<string, string> = {
  PAID: 'bg-green-100 text-green-800',
  PENDING: 'bg-amber-100 text-amber-800',
  FAILED: 'bg-gray-200 text-gray-700',
  REFUNDED: 'bg-gray-200 text-gray-700',
};

/** Payments ledger of one booking: balance, history, and the actions the role allows. */
export async function PaymentsBlock({ booking, payments, can, hasClientEmail, cardPayUrl }: Props) {
  const { t, f: fmt } = await getAdminI18n();
  // One key per rendered form: a double submit is recorded once (see lib/admin/payments.ts).
  // After a successful save the page re-renders with fresh keys.
  const paymentKey = crypto.randomUUID();
  const refundKey = crypto.randomUUID();
  const cardRefundKey = crypto.randomUUID();
  const refundableCard = payments.filter((p) => p.method === 'CARD' && p.kind === 'PAYMENT' && p.status === 'PAID' && p.providerTransactionId);
  const cardPending = payments.some((p) => p.method === 'CARD' && p.status === 'PENDING');
  const balance = booking.totalAmount - booking.paidAmount;
  const cancelled = booking.status === 'CANCELLED';
  const methodOptions = PAYMENT_METHODS.map((m) => (
    <option key={m} value={m}>
      {labelOf(t, 'paymentMethod', m)}
    </option>
  ));

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-text-secondary text-xs">{t('pb.stoimost')}</dt>
          <dd className="font-bold">{fmt.money(booking.totalAmount)}</dd>
        </div>
        <div>
          <dt className="text-text-secondary text-xs">{t('pb.oplacheno')}</dt>
          <dd className="font-bold text-green-700">{fmt.money(booking.paidAmount)}</dd>
        </div>
        <div>
          <dt className="text-text-secondary text-xs">{t('pb.ostatok')}</dt>
          {/* A cancelled booking owes nothing; money still held is shown as "to refund" in the status line. */}
          <dd className={`font-bold ${balance > 0 && !cancelled ? 'text-red-700' : ''}`}>{cancelled ? '—' : fmt.money(Math.max(0, balance))}</dd>
        </div>
      </dl>
      <p className="text-sm">
        {t('pb.statusLine')} <strong>{labelOf(t, 'paymentStatus', booking.paymentStatus)}</strong>
        {booking.refundAmount != null && cancelled && ` · ${t('pb.refundByRules', { v: fmt.money(booking.refundAmount) })}`}
      </p>

      {payments.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('pb.platezheyPokaNet')}</p>
      ) : (
        <ul className="divide-y divide-border-light text-sm" aria-label={t('pb.istoriyaPlatezhey')}>
          {payments.map((p) => (
            <li key={p.id} className="py-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  <strong>{labelOf(t, 'paymentKind', p.kind)}</strong> · {labelOf(t, 'paymentMethod', p.method)}{' '}
                  <Badge className={STATUS_STYLE[p.status]}>{labelOf(t, 'entryStatus', p.status)}</Badge>
                  {p.reversedBy && <Badge className="bg-gray-200 text-gray-700 ml-1">{t('pb.stornirovan')}</Badge>}
                </span>
                <span className={`font-semibold whitespace-nowrap ${p.signedAmount < 0 ? 'text-red-700' : 'text-green-700'}`}>
                  {p.signedAmount < 0 ? '−' : '+'}
                  {fmt.money(p.amount)}
                </span>
              </div>
              <p className="text-xs text-text-secondary">
                {fmt.dateTime(p.paidAt ?? p.createdAt)} · {p.recordedBy?.name ?? t('pb.sistema')}
                {p.reference && ` · №${p.reference}`}
                {p.note && ` · ${p.note}`}
              </p>
              {p.proofUrl && (
                <a href={p.proofUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-ink hover:underline">
                  {t('pb.podtverzhdenie')}
                </a>
              )}
              {p.status === 'PENDING' && p.method === 'CARD' && (
                <p className="text-xs text-text-secondary mt-1">{t('pb.klientOtkrylOplatu')}</p>
              )}
              {p.status === 'PENDING' && p.method !== 'CARD' && can.record && (
                <ActionForm action={settlePaymentAction} className="flex flex-wrap gap-2 mt-2">
                  <input type="hidden" name="paymentId" value={p.id} />
                  <button type="submit" name="outcome" value="PAID" className="px-3 py-1 rounded-lg text-xs font-semibold bg-green-600 text-white">
                    {t('pb.dengiPolucheny')}
                  </button>
                  <button type="submit" name="outcome" value="FAILED" className="px-3 py-1 rounded-lg text-xs font-semibold border border-border-light">
                    {t('pb.neProshel')}
                  </button>
                </ActionForm>
              )}
              {p.status === 'PAID' && p.kind !== 'REVERSAL' && p.method !== 'CARD' && !p.reversedBy && can.adjust && (
                <details className="mt-1">
                  <summary className="text-xs text-text-secondary cursor-pointer">{t('pb.stornirovatOshibochnayaOpera')}</summary>
                  <ActionForm action={reverseAction} className="flex flex-wrap gap-2 mt-2 items-end">
                    <input type="hidden" name="paymentId" value={p.id} />
                    <label className="flex-1 min-w-[10rem] text-xs">
                      {t('pb.prichina')}
                      <input name="reason" required minLength={5} maxLength={1000} className={inputClass} />
                    </label>
                    <SubmitButton variant="danger" confirm={t('pb.stornirovatOperatsiyuBudet')}>{t('pb.storno')}</SubmitButton>
                  </ActionForm>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      {can.record && !cancelled && balance > 0 && (
        <details className="border-t border-border-light pt-3" open>
          {/* Stays open after saving, so the confirmation message remains visible. */}
          <summary className="font-semibold text-sm cursor-pointer">{t('pb.dobavitOplatu')}</summary>
          <ActionForm action={recordPaymentAction} resetOnSuccess className="grid grid-cols-2 gap-2 mt-3">
            <input type="hidden" name="bookingId" value={booking.id} />
            <input type="hidden" name="requestKey" value={paymentKey} />
            <Field id="pay-amount" label={t('pb.summa')}>
              <input id="pay-amount" name="amount" type="number" min={1} max={balance} step={1} required defaultValue={balance} className={inputClass} />
            </Field>
            <Field id="pay-method" label={t('pb.sposob')}>
              <select id="pay-method" name="method" defaultValue="KASPI" className={inputClass}>
                {methodOptions}
              </select>
            </Field>
            <Field id="pay-status" label={t('pb.status')}>
              <select id="pay-status" name="status" defaultValue="PAID" className={inputClass}>
                <option value="PAID">{t('pb.dengiPolucheny')}</option>
                <option value="PENDING">{t('pb.ozhidaemOplatu')}</option>
              </select>
            </Field>
            <Field id="pay-date" label={t('pb.dataOplaty')}>
              <input id="pay-date" name="paidAt" type="datetime-local" className={inputClass} />
            </Field>
            <Field id="pay-ref" label={t('pb.nomerOperatsiiCheka')}>
              <input id="pay-ref" name="reference" maxLength={200} className={inputClass} />
            </Field>
            <Field id="pay-proof" label={t('pb.ssylkaNaPodtverzhdenie')}>
              <input id="pay-proof" name="proofUrl" type="url" maxLength={1000} placeholder="https://…" className={inputClass} />
            </Field>
            <div className="col-span-2">
              <Field id="pay-note" label={t('pb.kommentariy')}>
                <input id="pay-note" name="note" maxLength={1000} className={inputClass} />
              </Field>
            </div>
            <div className="col-span-2">
              <SubmitButton>{t('pb.provesti')}</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}

      {can.adjust && booking.paidAmount > 0 && (
        <details className="border-t border-border-light pt-3">
          <summary className="font-semibold text-sm cursor-pointer">{t('pb.vozvratKlientu')}</summary>
          <ActionForm action={refundAction} resetOnSuccess className="grid grid-cols-2 gap-2 mt-3">
            <input type="hidden" name="bookingId" value={booking.id} />
            <input type="hidden" name="requestKey" value={refundKey} />
            <Field id="ref-amount" label={t('pb.refundAmount', { n: fmt.number(booking.paidAmount) })}>
              <input
                id="ref-amount"
                name="amount"
                type="number"
                min={1}
                max={booking.paidAmount}
                step={1}
                required
                defaultValue={booking.refundAmount ?? booking.paidAmount}
                className={inputClass}
              />
            </Field>
            <Field id="ref-method" label={t('pb.sposob')}>
              <select id="ref-method" name="method" defaultValue="KASPI" className={inputClass}>
                {methodOptions}
              </select>
            </Field>
            <Field id="ref-ref" label={t('pb.nomerOperatsii')}>
              <input id="ref-ref" name="reference" maxLength={200} className={inputClass} />
            </Field>
            <Field id="ref-note" label={t('pb.prichina2')}>
              <input id="ref-note" name="note" required minLength={3} maxLength={1000} className={inputClass} />
            </Field>
            <div className="col-span-2">
              <SubmitButton variant="danger" confirm={t('pb.provestiVozvratOperatsiya')}>{t('pb.provestiVozvrat')}</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}

      {can.adjust && cardPayUrl && refundableCard.length > 0 && booking.paidAmount > 0 && (
        <details className="border-t border-border-light pt-3">
          <summary className="font-semibold text-sm cursor-pointer">{t('pb.vernutNaKartu')}</summary>
          <ActionForm action={cardRefundAction} resetOnSuccess className="grid grid-cols-2 gap-2 mt-3">
            <input type="hidden" name="requestKey" value={cardRefundKey} />
            <div className="col-span-2">
              <Field id="card-ref-payment" label={t('pb.oplataKartoy')}>
                <select id="card-ref-payment" name="paymentId" className={inputClass}>
                  {refundableCard.map((p) => (
                    <option key={p.id} value={p.id}>
                      {fmt.dateTime(p.paidAt ?? p.createdAt)} · {fmt.money(p.amount)}
                      {p.note?.includes('••••') ? ` · ${p.note.slice(p.note.indexOf('••••'))}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field id="card-ref-amount" label={t('pb.summaOt10')}>
              <input
                id="card-ref-amount"
                name="amount"
                type="number"
                min={10}
                max={booking.paidAmount}
                step={1}
                required
                defaultValue={Math.min(booking.refundAmount ?? booking.paidAmount, booking.paidAmount)}
                className={inputClass}
              />
            </Field>
            <Field id="card-ref-note" label={t('pb.prichina2')}>
              <input id="card-ref-note" name="note" required minLength={3} maxLength={1000} className={inputClass} />
            </Field>
            <div className="col-span-2">
              <SubmitButton variant="danger" confirm={t('pb.vernutDengiNa')}>
                {t('pb.vernutNaKartu2')}
              </SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}

      {can.record && cardPayUrl && (cardPending || (!cancelled && balance > 0)) && (
        <div className="border-t border-border-light pt-3 space-y-2">
          <p className="font-semibold text-sm">{t('pb.oplataKartoyOnlayn')}</p>
          {!cancelled && balance > 0 && (
            <>
              <label htmlFor="card-link" className="sr-only">
                {t('pb.ssylkaNaOplatu')}
              </label>
              <input id="card-link" readOnly value={cardPayUrl} className={`${inputClass} text-xs`} />
              <ActionForm action={cardLinkAction} className="space-y-2">
                <input type="hidden" name="bookingId" value={booking.id} />
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" name="notify" defaultChecked={hasClientEmail} disabled={!hasClientEmail} />
                  {hasClientEmail ? t('pb.otpravitKlientuPismo') : t('pb.uKlientaNet')}
                </label>
                <SubmitButton>{t('pb.sohranitSsylkuNa')}</SubmitButton>
              </ActionForm>
            </>
          )}
          <ActionForm action={cardCheckAction}>
            <input type="hidden" name="bookingId" value={booking.id} />
            <SubmitButton variant="secondary" pendingLabel={t('pb.proveryaem')}>
              {t('pb.proveritOplatuV')}
            </SubmitButton>
          </ActionForm>
        </div>
      )}

      {can.record && !cancelled && (
        <details className="border-t border-border-light pt-3" open={balance > 0}>
          <summary className="font-semibold text-sm cursor-pointer">{t('pb.ssylkaNaOplatu2')}</summary>
          {booking.paymentLinkUrl && (
            <p className="text-xs mt-2 break-all">
              {t('pb.current')}{' '}
              <a href={booking.paymentLinkUrl} target="_blank" rel="noopener noreferrer" className="text-brand-ink hover:underline">
                {booking.paymentLinkUrl}
              </a>
            </p>
          )}
          <ActionForm action={paymentLinkAction} className="space-y-2 mt-2">
            <input type="hidden" name="bookingId" value={booking.id} />
            <label htmlFor="link-url" className="sr-only">
              {t('pb.ssylkaNaOplatu3')}
            </label>
            <input id="link-url" name="url" type="url" required maxLength={1000} placeholder="https://kaspi.kz/pay/…" defaultValue={booking.paymentLinkUrl ?? ''} className={inputClass} />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" name="notify" defaultChecked={hasClientEmail} disabled={!hasClientEmail} />
              {hasClientEmail ? t('pb.otpravitKlientuPismo') : t('pb.uKlientaNet2')}
            </label>
            <SubmitButton variant="secondary">{t('pb.sohranitSsylku')}</SubmitButton>
          </ActionForm>
        </details>
      )}
    </div>
  );
}

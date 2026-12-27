'use client';

import { type FormEvent, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Dialog, DialogActions } from '@/components/Dialog';
import { messageOf, request } from '@/lib/admin-client';
import type { AdminTrip } from '@/lib/admin-types';
import {
  formatDayTime,
  formatMoney,
  statusMeta,
  tripCode,
  tripStatusOrder,
} from '@/lib/trip-status';

type Props = {
  trip: AdminTrip;
  onClose: () => void;
  // eslint-disable-next-line no-unused-vars
  onSaved: (message: string) => void;
};

const CANCEL_REASONS = ['Araç arızası', 'Hava koşulları', 'Yol kapalı', 'Yetersiz yolcu'];

const describe = (trip: AdminTrip) =>
  `${tripCode(trip.id)} · ${trip.originName} → ${trip.destinationName} · ${formatDayTime(trip.departureTime)}`;

/** Submits a form in a dialog and keeps the dialog open when the server refuses. */
function useSubmit(send: () => Promise<string>, onSaved: Props['onSaved']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await send());
    } catch (cause) {
      setError(messageOf(cause));
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

export function CancelTripDialog({ trip, onClose, onSaved }: Props) {
  const [reason, setReason] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    const result = await request<{ cancelledTickets: number; refundMinor: number }>(
      `trips/${trip.id}/cancel`,
      'POST',
      { reason },
    );
    return result.cancelledTickets
      ? `Sefer iptal edildi. ${result.cancelledTickets} bilet kapatıldı, iade edilecek tutar ${formatMoney(result.refundMinor)}.`
      : 'Sefer iptal edildi.';
  }, onSaved);

  return (
    <Dialog title="Seferi iptal et" description={describe(trip)} onClose={onClose}>
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <p className="flex items-start gap-2 rounded-btn bg-[#FEF3C7] px-3 py-2.5 text-sm text-[#92400E]">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              {trip.soldSeats
                ? `${trip.soldSeats} koltuk satılmış. Biletlerin hepsi iptal edilir ve yolcular bunu biletlerinde görür. Ödemelerin iadesini ayrıca yapmanız gerekir. `
                : 'Bu seferde satılmış bilet yok. '}
              İptal edilen sefer yeniden açılamaz.
            </span>
          </p>
          <label className="block">
            <span className="ops-label">Gerekçe</span>
            <input
              className="ops-field"
              list="cancel-reasons"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Örneğin araç arızası"
              minLength={3}
              maxLength={500}
              required
              autoFocus
            />
            <datalist id="cancel-reasons">
              {CANCEL_REASONS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>
        </div>
        <DialogActions
          error={error}
          busy={busy}
          label="Seferi iptal et"
          busyLabel="İptal ediliyor…"
          danger
          disabled={reason.trim().length < 3}
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
}

export function TripStatusDialog({ trip, onClose, onSaved }: Props) {
  const options = tripStatusOrder.filter(
    (status) => status !== 'cancelled' && status !== trip.status,
  );
  const [status, setStatus] = useState<string>('');
  const [reason, setReason] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    await request(`trips/${trip.id}/status`, 'POST', { status, reason });
    return `Sefer durumu “${statusMeta(status).label}” olarak düzeltildi.`;
  }, onSaved);

  return (
    <Dialog title="Sefer durumunu düzelt" description={describe(trip)} onClose={onClose}>
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-sm text-adm-muted">
            Durumu normalde şoför ilerletir ve geri alamaz. Yanlış basılan ya da unutulan adımı
            buradan düzeltin; gerekçe işlem geçmişine yazılır.
          </p>
          <fieldset>
            <legend className="ops-label">
              Şu an: {statusMeta(trip.status).label}. Doğru durum:
            </legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {options.map((item) => (
                <label
                  key={item}
                  className="flex h-11 cursor-pointer items-center gap-2 rounded-btn border border-adm-line px-3 text-sm font-medium has-[:checked]:border-adm-brand has-[:checked]:bg-adm-sel-bg"
                >
                  <input
                    type="radio"
                    name="status"
                    value={item}
                    checked={status === item}
                    onChange={() => setStatus(item)}
                    className="h-4 w-4 accent-[#B8261B]"
                    required
                  />
                  {statusMeta(item).label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <span className="ops-label">Gerekçe</span>
            <input
              className="ops-field"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Örneğin şoför yanlışlıkla bitirdi"
              minLength={3}
              maxLength={500}
              required
            />
          </label>
        </div>
        <DialogActions
          error={error}
          busy={busy}
          label="Durumu düzelt"
          disabled={!status || reason.trim().length < 3}
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
}

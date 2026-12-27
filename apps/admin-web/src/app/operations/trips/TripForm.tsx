'use client';

import { type FormEvent, useMemo, useState } from 'react';
import { Clock, TriangleAlert } from 'lucide-react';
import { Dialog, DialogActions } from '@/components/Dialog';
import { messageOf, request } from '@/lib/admin-client';
import type { AdminTransport, AdminTrip } from '@/lib/admin-types';
import { busConflict } from '@/lib/trip-board';
import {
  dayKey,
  formatClock,
  formatDay,
  formatDayTime,
  formatDuration,
  operationsInstant,
  shiftDay,
  tripCode,
} from '@/lib/trip-status';

const MINUTE_MS = 60 * 1000;

/**
 * Opens a trip, or changes one. A new trip can start from another one (`template`): the same plan
 * a day later, which is how a daily timetable is filled.
 */
export function TripForm({
  transport,
  trip,
  template,
  onClose,
  onSaved,
}: {
  transport: AdminTransport;
  trip?: AdminTrip;
  template?: AdminTrip;
  onClose: () => void;
  // eslint-disable-next-line no-unused-vars
  onSaved: (tripId: string, message: string) => void;
}) {
  const { routes, buses, trips } = transport;
  const source = trip ?? template;
  const today = dayKey(new Date());
  const [routeId, setRouteId] = useState(
    source?.routeId ?? (routes.length === 1 ? routes[0]!.id : ''),
  );
  const [busId, setBusId] = useState(source?.busId ?? '');
  const [day, setDay] = useState(() => {
    if (trip) return dayKey(trip.departureTime);
    const from = template ? dayKey(template.departureTime) : today;
    return shiftDay(from > today ? from : today, 1);
  });
  const [time, setTime] = useState(source ? formatClock(source.departureTime) : '09:00');
  const [price, setPrice] = useState(source ? String(source.basePrice) : '');
  const [priceTouched, setPriceTouched] = useState(Boolean(source));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const route = routes.find((item) => item.id === routeId);
  const sold = trip?.soldSeats ?? 0;
  const departure = operationsInstant(day, time);
  const arrival =
    departure && route?.durationMinutes
      ? new Date(departure.getTime() + route.durationMinutes * MINUTE_MS)
      : null;
  const conflict = useMemo(
    () =>
      busId && departure && arrival
        ? busConflict(trips, { busId, departureTime: departure, arrivalTime: arrival }, trip?.id)
        : undefined,
    [arrival?.getTime(), busId, departure?.getTime(), trip?.id, trips],
  );

  /** The last price asked for on this route, unless the operator already typed one. */
  function chooseRoute(id: string) {
    setRouteId(id);
    if (priceTouched) return;
    const last = trips
      .filter((item) => item.routeId === id)
      .sort((a, b) => b.departureTime.localeCompare(a.departureTime))[0];
    setPrice(last ? String(last.basePrice) : '');
  }

  const changes: Record<string, unknown> = {};
  if (trip) {
    if (Number(price) !== trip.basePrice) changes.price = Number(price);
    if (busId !== trip.busId) changes.busId = busId;
    if (day !== dayKey(trip.departureTime) || time !== formatClock(trip.departureTime)) {
      Object.assign(changes, { day, time });
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (trip) {
        await request(`trips/${trip.id}`, 'PATCH', changes);
        onSaved(trip.id, 'Sefer güncellendi.');
      } else {
        const created = await request<{ id: string }>('trips', 'POST', {
          routeId,
          busId,
          day,
          time,
          price: Number(price),
        });
        onSaved(created.id, 'Sefer açıldı ve satışa çıktı. Şimdi şoför atayabilirsiniz.');
      }
    } catch (cause) {
      setError(messageOf(cause, 'Sefer kaydedilemedi.'));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={trip ? 'Seferi düzenle' : 'Yeni sefer'}
      description={
        trip
          ? `${tripCode(trip.id)} · ${trip.originName} → ${trip.destinationName}`
          : template
            ? `${formatDayTime(template.departureTime)} seferinden kopyalanıyor`
            : 'Kaydettiğinizde koltuklar hemen satışa açılır.'
      }
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="grid gap-4 overflow-y-auto px-5 py-4 sm:grid-cols-2">
          {!trip ? (
            <label className="sm:col-span-2">
              <span className="ops-label">Güzergâh</span>
              <select
                className="ops-field"
                value={routeId}
                onChange={(event) => chooseRoute(event.target.value)}
                required
              >
                <option value="" disabled>
                  Güzergâh seçin
                </option>
                {routes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.originName} → {item.destinationName}
                    {item.durationMinutes ? ` · ${formatDuration(item.durationMinutes)}` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="sm:col-span-2">
            <span className="ops-label">Otobüs</span>
            <select
              className="ops-field"
              value={busId}
              onChange={(event) => setBusId(event.target.value)}
              required
            >
              <option value="" disabled>
                Otobüs seçin
              </option>
              {buses.map((bus) => {
                // Seats of this trip must exist on the new bus; the server compares the plans.
                const otherPlan = trip !== undefined && bus.totalSeats !== trip.totalSeats;
                return (
                  <option key={bus.id} value={bus.id} disabled={otherPlan}>
                    {bus.plateNumber}
                    {bus.model ? ` · ${bus.model}` : ''} · {bus.totalSeats} koltuk
                    {otherPlan ? ' (koltuk planı farklı)' : ''}
                  </option>
                );
              })}
            </select>
            {conflict ? (
              <span className="mt-1.5 flex items-start gap-1.5 text-xs text-[#92400E]">
                <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                Bu otobüs {formatDay(conflict.departureTime)} {formatClock(conflict.departureTime)}–
                {formatClock(conflict.arrivalTime)} arasında {conflict.originName} →{' '}
                {conflict.destinationName} seferinde.
              </span>
            ) : null}
          </label>

          <label>
            <span className="ops-label">Kalkış günü</span>
            <input
              className="ops-field"
              type="date"
              value={day}
              // A trip nobody started keeps its past day while only its bus or price changes.
              min={trip ? undefined : today}
              max={shiftDay(today, 365)}
              onChange={(event) => setDay(event.target.value)}
              disabled={sold > 0}
              required
            />
          </label>
          <label>
            <span className="ops-label">Kalkış saati</span>
            <input
              className="ops-field"
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
              disabled={sold > 0}
              required
            />
          </label>
          {sold > 0 ? (
            <p className="-mt-2 text-xs text-adm-muted sm:col-span-2">
              Bilet satıldığı için gün ve saat değiştirilemez. Gerekirse seferi iptal edip yenisini
              açın.
            </p>
          ) : null}

          <label>
            <span className="ops-label">Bilet fiyatı (₺)</span>
            <input
              className="ops-field"
              type="number"
              inputMode="decimal"
              value={price}
              min="1"
              max="100000"
              step="0.01"
              onChange={(event) => {
                setPrice(event.target.value);
                setPriceTouched(true);
              }}
              required
            />
            {trip ? (
              <span className="ops-hint block">Satılmış biletlerin fiyatı değişmez.</span>
            ) : null}
          </label>
          <div>
            <span className="ops-label">Varış</span>
            <p className="flex h-10 items-center gap-2 text-sm" aria-live="polite">
              <Clock className="h-4 w-4 shrink-0 text-adm-muted" aria-hidden />
              {arrival && departure ? (
                <span>
                  {dayKey(arrival) === dayKey(departure)
                    ? formatClock(arrival)
                    : formatDayTime(arrival)}
                  <span className="text-adm-muted">
                    {' '}
                    · {formatDuration(route!.durationMinutes)}
                  </span>
                </span>
              ) : (
                <span className="text-adm-muted">
                  {route && !route.durationMinutes
                    ? 'Bu güzergâhın durak süreleri tanımlı değil'
                    : 'Güzergâha göre hesaplanır'}
                </span>
              )}
            </p>
          </div>
        </div>
        <DialogActions
          error={error}
          busy={busy}
          label={trip ? 'Kaydet' : 'Seferi aç'}
          disabled={trip !== undefined && !Object.keys(changes).length}
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
}

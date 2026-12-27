'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { UserRoundCheck, UserX } from 'lucide-react';
import { Avatar } from '@/components/ui';
import { messageOf, request, type RequestError } from '@/lib/admin-client';
import type { AdminTrip, DriverRecord } from '@/lib/admin-types';
import { formatDayTime, initials, isClosedTrip, tripsOverlap } from '@/lib/trip-status';

const nameOf = (driver: DriverRecord) => `${driver.firstName} ${driver.lastName}`;

/** Picks the driver of one open trip. Someone who already drives at that time needs a reason. */
export function DriverAssignment({
  trip,
  trips,
  drivers,
  onSaved,
}: {
  trip: AdminTrip;
  trips: AdminTrip[];
  drivers: DriverRecord[];
  // eslint-disable-next-line no-unused-vars
  onSaved: (message: string) => void;
}) {
  const [selected, setSelected] = useState(trip.driverId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [override, setOverride] = useState(false);
  const [refused, setRefused] = useState(false);
  const [reason, setReason] = useState('');
  const [removing, setRemoving] = useState(false);

  const conflicts = useMemo(() => {
    const map = new Map<string, AdminTrip>();
    for (const other of trips) {
      if (other.id === trip.id || !other.driverId || isClosedTrip(other.status)) continue;
      if (tripsOverlap(trip, other)) map.set(other.driverId, other);
    }
    return map;
  }, [trip, trips]);

  const candidates = drivers
    .filter((driver) => driver.isActive || driver.id === trip.driverId)
    .sort((a, b) => Number(conflicts.has(a.id)) - Number(conflicts.has(b.id)));
  const target = drivers.find((driver) => driver.id === selected);
  const blocked = conflicts.has(selected) && !override;

  async function save(send: () => Promise<string>) {
    setBusy(true);
    setError('');
    try {
      onSaved(await send());
    } catch (cause) {
      const overlap = (cause as RequestError).code === 'TRIP_OVERLAP';
      if (overlap) setRefused(true);
      setError(
        overlap
          ? `${messageOf(cause)} Yine de atamak için çakışmayı gerekçeyle geçin.`
          : messageOf(cause, 'Atama güncellenemedi.'),
      );
      setBusy(false);
    }
  }

  const assign = () =>
    save(async () => {
      await request(`trips/${trip.id}/driver`, 'PUT', { driverId: selected, override, reason });
      return `${nameOf(target!)} atandı.`;
    });
  const unassign = () =>
    save(async () => {
      await request(`trips/${trip.id}/driver`, 'DELETE');
      return 'Şoför ataması kaldırıldı.';
    });

  if (!drivers.length) {
    return (
      <p className="text-sm text-adm-muted">
        Henüz şoför hesabı yok.{' '}
        <Link href="/operations/drivers" className="ops-link">
          Şoför hesabı aç
        </Link>
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <fieldset disabled={busy} aria-label="Şoför seçimi" className="min-w-0">
        <ul className="max-h-80 space-y-1.5 overflow-y-auto">
          {candidates.map((driver) => {
            const conflict = conflicts.get(driver.id);
            const current = driver.id === trip.driverId;
            const disabled = !driver.isActive || (Boolean(conflict) && !override && !current);
            const checked = selected === driver.id;
            return (
              <li key={driver.id}>
                <label
                  className={`flex min-h-12 items-center gap-3 rounded-btn border px-3 py-2 text-sm transition ${
                    checked ? 'border-adm-brand bg-adm-sel-bg' : 'border-adm-line hover:bg-adm-bg'
                  } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  <input
                    type="radio"
                    name={`driver-${trip.id}`}
                    value={driver.id}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => setSelected(driver.id)}
                    className="h-4 w-4 accent-[#B8261B]"
                  />
                  <Avatar name={initials(driver.firstName, driver.lastName)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{nameOf(driver)}</span>
                    <span className="block truncate text-xs text-adm-muted">
                      {conflict
                        ? `${formatDayTime(conflict.departureTime)} ${conflict.originName} → ${conflict.destinationName}`
                        : driver.email}
                    </span>
                  </span>
                  {current ? (
                    <span className="chip-status chip-live">Mevcut</span>
                  ) : conflict ? (
                    <span className="chip-status chip-danger">Çakışma</span>
                  ) : null}
                  {!driver.isActive ? (
                    <span className="chip-status chip-neutral">Pasif</span>
                  ) : null}
                </label>
              </li>
            );
          })}
          {!candidates.length ? (
            <li className="text-sm text-adm-muted">Etkin şoför hesabı yok.</li>
          ) : null}
        </ul>
      </fieldset>

      {conflicts.size || refused ? (
        <label className="flex min-h-9 items-center gap-2 text-sm text-adm-muted">
          <input
            type="checkbox"
            checked={override}
            onChange={(event) => setOverride(event.target.checked)}
            disabled={busy}
            className="h-4 w-4 accent-[#B8261B]"
          />
          Çakışmayı gerekçeyle geç
        </label>
      ) : null}
      {override ? (
        <label className="block">
          <span className="ops-label">Gerekçe</span>
          <input
            className="ops-field"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
          />
        </label>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-[#991B1B]">
          {error}
        </p>
      ) : null}

      {removing ? (
        <div className="space-y-2 rounded-btn bg-adm-bg p-3 text-sm">
          <p>Atama kaldırılırsa şoför bu seferi göremez. Kaldırılsın mı?</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="ops-btn ops-btn-secondary flex-1"
              onClick={() => setRemoving(false)}
            >
              Vazgeç
            </button>
            <button
              type="button"
              className="ops-btn ops-btn-danger flex-1"
              disabled={busy}
              onClick={() => void unassign()}
            >
              Kaldır
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="ops-btn ops-btn-primary w-full"
            disabled={
              busy ||
              selected === (trip.driverId ?? '') ||
              !target?.isActive ||
              blocked ||
              (override && reason.trim().length < 3)
            }
            onClick={() => void assign()}
          >
            <UserRoundCheck className="h-4 w-4" aria-hidden />
            {busy ? 'Kaydediliyor…' : trip.driverId ? 'Şoförü değiştir' : 'Şoförü ata'}
          </button>
          {trip.driverId ? (
            <button
              type="button"
              className="ops-btn ops-btn-secondary w-full"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              <UserX className="h-4 w-4" aria-hidden />
              Atamayı kaldır
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

'use client';

import { type ReactNode, startTransition, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Lock, MapPinned, Pencil, Ticket, Undo2, X } from 'lucide-react';
import { AuditDetails } from '@/components/AuditDetails';
import { StatusChip } from '@/components/ui';
import { messageOf, request } from '@/lib/admin-client';
import type { AdminTransport, AdminTrip, AuditEntry, DriverRecord } from '@/lib/admin-types';
import { auditTitle } from '@/lib/audit-text';
import {
  formatClock,
  formatDayTime,
  formatDuration,
  formatLongDay,
  formatMoney,
  isClosedTrip,
  isOpenTrip,
  isRunningTrip,
  tripCode,
} from '@/lib/trip-status';
import { DriverAssignment } from './DriverAssignment';
import { CancelTripDialog, TripStatusDialog } from './TripDialogs';
import { TripForm } from './TripForm';

/** One trip: what it is, what can be done with it, its driver and everything done to it so far. */
export function TripPanel({
  trip,
  transport,
  drivers,
  notice,
  version,
  onChanged,
  onCopy,
}: {
  trip: AdminTrip;
  transport: AdminTransport;
  drivers: DriverRecord[];
  notice: string;
  /** Changes whenever the trips were read again; the history is then read again too. */
  version: string;
  // eslint-disable-next-line no-unused-vars
  onChanged: (message: string) => void;
  onCopy: () => void;
}) {
  const [dialog, setDialog] = useState<'edit' | 'cancel' | 'status' | null>(null);
  const driver = drivers.find((item) => item.id === trip.driverId);
  const open = isOpenTrip(trip.status);
  const minutes = Math.round(
    (new Date(trip.arrivalTime).getTime() - new Date(trip.departureTime).getTime()) / 60_000,
  );
  const close = () => setDialog(null);
  // As one transition: the dialog closes when the changed trip has arrived, not before.
  const saved = (message: string) =>
    startTransition(() => {
      close();
      onChanged(message);
    });

  return (
    <>
      <section className="surface" aria-label="Sefer ayrıntısı">
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-adm-muted">{tripCode(trip.id)}</span>
            <StatusChip status={trip.status} />
          </div>
          <div>
            <h2 className="text-lg font-semibold leading-snug">
              {trip.originName} → {trip.destinationName}
            </h2>
            <p className="mt-0.5 text-sm text-adm-muted">
              {formatLongDay(trip.departureTime)} · {formatClock(trip.departureTime)}–
              {formatClock(trip.arrivalTime)} · {formatDuration(minutes)}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <Fact label="Otobüs">
              <span className="plate">{trip.plateNumber}</span>
            </Fact>
            <Fact label="Fiyat">{formatMoney(Math.round(trip.basePrice * 100))}</Fact>
            <Fact label="Dolu koltuk">
              {trip.soldSeats}/{trip.totalSeats}
            </Fact>
          </dl>

          {notice ? (
            <p role="status" className="rounded-btn bg-[#DCFCE7] px-3 py-2 text-sm text-[#166534]">
              {notice}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {open ? (
              <button
                type="button"
                className="ops-btn ops-btn-secondary px-3"
                onClick={() => setDialog('edit')}
              >
                <Pencil className="h-4 w-4" aria-hidden />
                Düzenle
              </button>
            ) : null}
            <button type="button" className="ops-btn ops-btn-secondary px-3" onClick={onCopy}>
              <Copy className="h-4 w-4" aria-hidden />
              Kopyala
            </button>
            <Link href={`/tickets?tripId=${trip.id}`} className="ops-btn ops-btn-secondary px-3">
              <Ticket className="h-4 w-4" aria-hidden />
              Biletler
            </Link>
            {isRunningTrip(trip.status) ? (
              <Link
                href={`/operations/fleet?trip=${trip.id}`}
                className="ops-btn ops-btn-secondary px-3"
              >
                <MapPinned className="h-4 w-4" aria-hidden />
                Haritada aç
              </Link>
            ) : null}
          </div>
          {trip.status !== 'cancelled' ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-adm-line pt-3">
              <button
                type="button"
                className="ops-link inline-flex min-h-9 items-center gap-1.5 text-sm"
                onClick={() => setDialog('status')}
              >
                <Undo2 className="h-4 w-4" aria-hidden />
                Durumu düzelt
              </button>
              {open ? (
                <button
                  type="button"
                  className="ops-link inline-flex min-h-9 items-center gap-1.5 text-sm"
                  onClick={() => setDialog('cancel')}
                >
                  <X className="h-4 w-4" aria-hidden />
                  Seferi iptal et
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      <section className="surface" aria-label="Şoför ata">
        <h2 className="border-b border-adm-line px-4 py-3 text-sm font-semibold">Şoför</h2>
        <div className="p-4">
          {isClosedTrip(trip.status) ? (
            <p className="flex items-center gap-2 text-sm text-adm-muted">
              <Lock className="h-4 w-4 shrink-0" aria-hidden />
              {driver ? `${driver.firstName} ${driver.lastName}` : 'Şoför atanmadı'} · sefer kapalı
            </p>
          ) : (
            <DriverAssignment
              key={`${trip.id}:${trip.driverId ?? ''}:${version}`}
              trip={trip}
              trips={transport.trips}
              drivers={drivers}
              onSaved={onChanged}
            />
          )}
        </div>
      </section>

      <TripHistory tripId={trip.id} version={version} />

      {dialog === 'edit' ? (
        <TripForm
          transport={transport}
          trip={trip}
          onClose={close}
          onSaved={(_id, message) => saved(message)}
        />
      ) : null}
      {dialog === 'cancel' ? (
        <CancelTripDialog trip={trip} onClose={close} onSaved={saved} />
      ) : null}
      {dialog === 'status' ? (
        <TripStatusDialog trip={trip} onClose={close} onSaved={saved} />
      ) : null}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-btn bg-adm-bg p-2.5">
      <dt className="text-xs text-adm-muted">{label}</dt>
      <dd className="mt-0.5 truncate font-medium">{children}</dd>
    </div>
  );
}

function TripHistory({ tripId, version }: { tripId: string; version: string }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    async (stillWanted: () => boolean = () => true) => {
      setError('');
      try {
        const history = await request<AuditEntry[]>(`trips/${tripId}/history`);
        if (stillWanted()) setEntries(history);
      } catch (cause) {
        if (stillWanted()) setError(messageOf(cause));
      }
    },
    [tripId],
  );

  useEffect(() => {
    let current = true;
    void load(() => current);
    return () => {
      current = false;
    };
  }, [load, version]);

  return (
    <section className="surface" aria-label="İşlem geçmişi">
      <h2 className="border-b border-adm-line px-4 py-3 text-sm font-semibold">İşlem geçmişi</h2>
      {error ? (
        <div className="flex items-center justify-between gap-3 px-4 py-4 text-sm" role="alert">
          <span className="text-adm-muted">{error}</span>
          <button type="button" className="ops-link shrink-0" onClick={() => void load()}>
            Tekrar dene
          </button>
        </div>
      ) : entries === null ? (
        <div className="space-y-2 p-4" aria-hidden>
          <div className="skeleton h-4 w-2/3" />
          <div className="skeleton h-4 w-1/2" />
        </div>
      ) : entries.length ? (
        <ol className="max-h-96 divide-y divide-adm-line overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.id} className="px-4 py-3">
              <p className="text-sm font-medium">{auditTitle(entry)}</p>
              <AuditDetails entry={entry} />
              <p className="mt-1 text-xs text-adm-muted">
                {formatDayTime(entry.createdAt)} · {entry.actor}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-4 py-5 text-sm text-adm-muted">
          Bu seferde panelden yapılmış bir değişiklik yok.
        </p>
      )}
    </section>
  );
}

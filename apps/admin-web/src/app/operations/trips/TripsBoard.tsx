'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { TRIP_COLUMNS, TripCells, TripHeadings } from '@/components/TripCells';
import { EmptyRow } from '@/components/ui';
import type { AdminTransport, AdminTrip, DriverRecord } from '@/lib/admin-types';
import {
  groupByDay,
  isLateToStart,
  matchesFilter,
  matchesSearch,
  tripPeriod,
  type TripFilter,
  type TripPeriod,
} from '@/lib/trip-board';
import { formatClock, isClosedTrip, tripCode } from '@/lib/trip-status';
import { TripForm } from './TripForm';
import { TripPanel } from './TripPanel';

const FILTERS: Array<{ id: TripFilter; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'unassigned', label: 'Şoförsüz' },
  { id: 'scheduled', label: 'Planlandı' },
  { id: 'boarding', label: 'Yolcu alımı' },
  { id: 'in_transit', label: 'Yolda' },
  { id: 'completed', label: 'Tamamlandı' },
  { id: 'cancelled', label: 'İptal' },
];

const PERIODS: Array<{ id: TripPeriod; label: string }> = [
  { id: 'upcoming', label: 'Bugün ve sonrası' },
  { id: 'past', label: 'Son 30 gün' },
];

/**
 * Every trip by day, and beside it the one that is open. The address says which one that is
 * (`?trip=`), so it can be linked to; `?new=1` opens the form for a new trip.
 */
export function TripsBoard({
  transport,
  drivers,
  now: loadedAt,
}: {
  transport: AdminTransport;
  drivers: DriverRecord[];
  now: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [refreshing, startRefresh] = useTransition();
  const { trips } = transport;
  const now = useMemo(() => new Date(loadedAt), [loadedAt]);
  const requested = params.get('trip');
  const creating = params.get('new') === '1';
  const template = trips.find((trip) => trip.id === params.get('from'));

  const [period, setPeriod] = useState<TripPeriod>(() => {
    const trip = trips.find((item) => item.id === requested);
    return trip ? tripPeriod(trip, now) : 'upcoming';
  });
  const [filter, setFilter] = useState<TripFilter>('all');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<{ tripId: string; text: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const driverById = useMemo(() => new Map(drivers.map((d) => [d.id, d])), [drivers]);
  const driverName = useCallback(
    (trip: AdminTrip) => {
      const driver = trip.driverId ? driverById.get(trip.driverId) : undefined;
      return driver ? `${driver.firstName} ${driver.lastName}` : '';
    },
    [driverById],
  );
  const inPeriod = useMemo(
    () => trips.filter((trip) => tripPeriod(trip, now) === period),
    [now, period, trips],
  );
  const days = useMemo(
    () =>
      groupByDay(
        inPeriod.filter(
          (trip) => matchesFilter(trip, filter) && matchesSearch(trip, query, driverName(trip)),
        ),
        period,
        now,
      ),
    [driverName, filter, inPeriod, now, period, query],
  );

  // Without a choice in the address: the next trip without a driver, or simply the next trip.
  const suggested = useMemo(() => {
    const next = groupByDay(
      trips.filter((trip) => tripPeriod(trip, now) === 'upcoming' && !isClosedTrip(trip.status)),
      'upcoming',
      now,
    ).flatMap((day) => day.trips);
    return next.find((trip) => !trip.driverId) ?? next[0];
  }, [now, trips]);
  const selected = requested
    ? trips.find((trip) => trip.id === requested)
    : (template ?? suggested);

  // Only for the trip the page was opened with; later choices scroll by themselves.
  const opened = useRef(requested);
  useEffect(() => {
    if (opened.current && window.matchMedia('(max-width: 1279px)').matches) {
      panel.current?.scrollIntoView({ block: 'start' });
    }
  }, []);

  /** Reads the page again under another address; `also` takes effect together with the answer. */
  const reload = (search: string, also: () => void = () => {}) =>
    startRefresh(() => {
      also();
      if (search === `?${params}`) router.refresh();
      else router.replace(`/operations/trips${search}`, { scroll: false });
    });

  /**
   * Changes only the address. Next throws away a refresh that is asked for right after this, or is
   * still on its way (15.5: a restored address replaces it), so then the page is read again.
   */
  const show = (search: string) => {
    if (refreshing) reload(search);
    else window.history.replaceState(null, '', `/operations/trips${search}`);
  };

  const select = (tripId: string) => {
    show(`?trip=${tripId}`);
    // On phones and tablets the panel stands below the list.
    if (window.matchMedia('(max-width: 1279px)').matches) {
      panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // The trip is named in the address, or one that just got its driver would make way for the next.
  const changed = (tripId: string, text: string) =>
    reload(`?trip=${tripId}`, () => setNotice({ tripId, text }));

  return (
    <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="surface min-w-0" aria-label="Sefer listesi" aria-busy={refreshing}>
        <div className="space-y-3 border-b border-adm-line p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="ops-segment" role="group" aria-label="Dönem">
              {PERIODS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={period === item.id}
                  onClick={() => setPeriod(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="relative min-w-52 flex-1">
              <span className="sr-only">Seferlerde ara</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted"
                aria-hidden
              />
              <input
                type="search"
                className="ops-field pl-9"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Plaka, güzergâh, şoför veya sefer kodu"
              />
            </label>
          </div>
          <div
            className="no-scrollbar flex gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible"
            role="group"
            aria-label="Durum filtresi"
          >
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="ops-filter group"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
                <span className="rounded-full bg-adm-bg px-1.5 text-xs group-aria-pressed:bg-white/20">
                  {inPeriod.filter((trip) => matchesFilter(trip, item.id)).length}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="table-box">
          <table className="data-grid">
            <thead>
              <TripHeadings first="Saat" />
            </thead>
            {days.map((day) => (
              <tbody key={day.key}>
                <tr>
                  <th scope="rowgroup" colSpan={TRIP_COLUMNS}>
                    {day.title}
                    <span className="ml-2 font-normal text-adm-muted">
                      {day.trips.length} sefer
                    </span>
                  </th>
                </tr>
                {day.trips.map((trip) => {
                  const active = trip.id === selected?.id;
                  return (
                    <tr
                      key={trip.id}
                      onClick={() => select(trip.id)}
                      className={`cursor-pointer ${active ? '!bg-adm-sel-bg' : ''}`}
                    >
                      <td className="whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            select(trip.id);
                          }}
                          className="relative min-h-11 text-left"
                          aria-pressed={active}
                        >
                          <span className="block font-medium">
                            {formatClock(trip.departureTime)}
                          </span>
                          <span className="block font-mono text-xs text-adm-muted">
                            {tripCode(trip.id)}
                          </span>
                          <span className="sr-only">
                            {trip.originName} → {trip.destinationName} seferini aç
                          </span>
                        </button>
                      </td>
                      <TripCells
                        trip={trip}
                        driver={driverById.get(trip.driverId ?? '')}
                        late={isLateToStart(trip, now)}
                      />
                    </tr>
                  );
                })}
              </tbody>
            ))}
            {!days.length ? (
              <tbody>
                <EmptyRow colSpan={TRIP_COLUMNS}>
                  {query || filter !== 'all'
                    ? 'Bu aramaya uyan sefer yok.'
                    : period === 'upcoming'
                      ? 'Bugün ve sonrası için açılmış sefer yok.'
                      : 'Son 30 günde sefer yok.'}
                </EmptyRow>
              </tbody>
            ) : null}
          </table>
        </div>
      </section>

      <div
        ref={panel}
        className="min-w-0 scroll-mt-20 space-y-3 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto"
      >
        {selected ? (
          <TripPanel
            key={selected.id}
            trip={selected}
            transport={transport}
            drivers={drivers}
            notice={notice?.tripId === selected.id ? notice.text : ''}
            version={loadedAt}
            onChanged={(text) => changed(selected.id, text)}
            onCopy={() => show(`?new=1&from=${selected.id}`)}
          />
        ) : (
          <section className="surface p-5 text-sm text-adm-muted">
            {requested
              ? 'Bu sefer bulunamadı ya da 30 günden eski.'
              : 'Ayrıntısını görmek için bir sefer seçin.'}
          </section>
        )}
      </div>

      {creating ? (
        <TripForm
          // Copying another trip while the form is open starts the form afresh.
          key={template?.id ?? 'new'}
          transport={transport}
          template={template}
          onClose={() => show(template ? `?trip=${template.id}` : '')}
          onSaved={(tripId, text) => {
            setPeriod('upcoming');
            setFilter('all');
            setQuery('');
            changed(tripId, text);
          }}
        />
      ) : null}
    </div>
  );
}

'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react';
import type { DriverIdentity, Trip, TripSummary } from './DriverProvider';
import { dayLabel, formatDuration, formatTime, formatToday, shortName } from '@/lib/format';
import { groupTrips } from '@/lib/trip-list';
import { stopCounts, type Person, type TripStop } from '@/lib/trip-model';
import { useNow } from '@/lib/use-now';

function departureChip(trip: Trip, now: number) {
  if (trip.status === 'boarding') return { text: 'Yolcu alımı', tone: 'live' };
  if (trip.status === 'in_transit') return { text: 'Sefer sürüyor', tone: 'live' };
  if (trip.status === 'completed') return { text: 'Tamamlandı', tone: 'done' };
  if (trip.status === 'cancelled') return { text: 'İptal edildi', tone: 'off' };
  if (!now) return { text: 'Planlandı', tone: 'plain' };
  const minutes = Math.round((new Date(trip.departureTime).getTime() - now) / 60_000);
  if (minutes < 0) return { text: `${formatDuration(-minutes)} gecikti`, tone: 'off' };
  if (minutes === 0) return { text: 'Kalkış saati geldi', tone: 'soon' };
  return { text: `Kalkışa ${formatDuration(minutes)}`, tone: minutes < 60 ? 'soon' : 'plain' };
}

const ROW_STATUS: Record<string, { text: string; tone: string }> = {
  scheduled: { text: 'Planlandı', tone: 'plain' },
  boarding: { text: 'Yolcu alımı', tone: 'live' },
  in_transit: { text: 'Sürüyor', tone: 'live' },
  completed: { text: 'Tamamlandı', tone: 'done' },
  cancelled: { text: 'İptal', tone: 'off' },
};

function TripRow({
  trip,
  current,
  day,
  onSelect,
}: {
  trip: TripSummary;
  current: boolean;
  /** "Yarın" or a date, for trips that do not leave today. */
  day?: string;
  onSelect: (tripId: string) => void;
}) {
  const status = ROW_STATUS[trip.status] ?? { text: trip.status, tone: 'plain' };
  return (
    <button
      type="button"
      className="trip-row"
      aria-current={current}
      onClick={() => onSelect(trip.id)}
    >
      <strong className="num-md">{formatTime(trip.departureTime)}</strong>
      <span>
        <b>
          {shortName(trip.route.origin.name)} → {shortName(trip.route.destination.name)}
        </b>
        <small>
          {day ? `${day} · ` : ''}
          {trip.bus.plateNumber} · {trip.passengerSummary.total} yolcu
        </small>
      </span>
      <em className="status" data-tone={status.tone}>
        {status.text}
      </em>
    </button>
  );
}

export function TodayScreen({
  visible,
  driver,
  trip,
  trips,
  loadError,
  busy,
  stops,
  people,
  stopIndex,
  onEnter,
  onSelect,
  onReload,
}: {
  visible: boolean;
  driver: DriverIdentity | null;
  trip: Trip | null;
  trips: TripSummary[];
  /** Why the trips could not be read; "no trip" must never stand for "no connection". */
  loadError: string | null;
  busy: boolean;
  stops: TripStop[];
  people: Person[];
  stopIndex: number;
  onEnter: () => void;
  onSelect: (tripId: string) => void;
  onReload: () => void;
}) {
  const now = useNow();
  const initials = driver
    ? `${driver.firstName.charAt(0)}${driver.lastName.charAt(0)}`.toLocaleUpperCase('tr-TR')
    : 'Ş';
  const started = trip?.status === 'boarding' || trip?.status === 'in_transit';
  const chip = trip ? departureChip(trip, now) : null;
  const span = Math.max(1, stops.length - 1);
  const done = trip?.status === 'completed' ? span : started ? stopIndex : 0;
  const day = trip && now ? dayLabel(trip.departureTime, now) : 'Bugün';
  const lists = groupTrips(trips, now || Date.now());

  return (
    <section className="today" data-on={visible} aria-hidden={!visible} aria-label="Bugün">
      <header className="today-top">
        <Image
          src="/brand/logo.png"
          alt="Siirt Kurtalan Ekspres"
          width={126}
          height={34}
          className="logo"
          priority
        />
        <Link
          href="/profile"
          className="avatar"
          aria-label={`Profil: ${driver?.firstName ?? 'Şoför'}`}
        >
          <span aria-hidden>{initials}</span>
          <i aria-hidden />
        </Link>
      </header>

      <div className="greeting">
        <span>{now ? formatToday(now) : ' '}</span>
        <h1>İyi günler{driver ? `, ${driver.firstName}` : ''}</h1>
      </div>

      {trip ? (
        <article className="next-trip">
          <div className="next-trip-head">
            <span className="eyebrow">
              {started
                ? 'Aktif sefer'
                : trip.status === 'scheduled'
                  ? 'Sıradaki sefer'
                  : 'Son sefer'}
            </span>
            {chip ? (
              <span className="status" data-tone={chip.tone}>
                <i aria-hidden />
                {chip.text}
              </span>
            ) : null}
          </div>
          <div className="next-trip-main">
            <div>
              {day === 'Bugün' ? null : <small className="next-day">{day}</small>}
              <strong className="clock">{formatTime(trip.departureTime)}</strong>
              <span>
                {shortName(trip.route.origin.name)} → {shortName(trip.route.destination.name)}
              </span>
            </div>
            <Image
              src="/brand/coach.jpg"
              alt={`Atanan otobüs, ${trip.bus.plateNumber}`}
              width={96}
              height={60}
              className="coach"
            />
          </div>

          <div
            className="rail"
            style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}
          >
            <span
              aria-hidden
              className="rail-line"
              style={{ left: `${50 / stops.length}%`, right: `${50 / stops.length}%` }}
            />
            <span
              aria-hidden
              className="rail-fill"
              style={{
                left: `${50 / stops.length}%`,
                width: `${((100 - 100 / stops.length) * done) / span}%`,
              }}
            />
            {stops.map((stop) => {
              const counts = stopCounts(people, stop.index);
              const passed = started && stop.index < stopIndex;
              const current = started && stop.index === stopIndex;
              const down = passed ? counts.downDone : counts.down;
              const up = passed ? counts.upDone : counts.up;
              return (
                <div key={stop.id} className="rail-stop">
                  <i data-state={passed ? 'passed' : current ? 'current' : 'ahead'} aria-hidden />
                  <b>{stop.short}</b>
                  <small>{formatTime(stop.time)}</small>
                  <span className="rail-counts" data-passed={passed}>
                    {down > 0 ? (
                      <span role="img" data-tone="down" aria-label={`${down} inecek`}>
                        <ArrowDown size={11} strokeWidth={3.4} aria-hidden />
                        {down}
                      </span>
                    ) : null}
                    {up > 0 ? (
                      <span role="img" data-tone="up" aria-label={`${up} binecek`}>
                        <ArrowUp size={11} strokeWidth={3.4} aria-hidden />
                        {up}
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="tags">
            <span className="plate">
              <i>TR</i>
              <b>{trip.bus.plateNumber}</b>
            </span>
            {trip.bus.totalSeats ? (
              <span className="tag">
                {trip.bus.totalSeats} koltuk
                {trip.bus.seatLayout?.layout ? ` · ${trip.bus.seatLayout.layout}` : ''}
              </span>
            ) : null}
          </div>
        </article>
      ) : (
        <article className="next-trip empty-trip" role={loadError ? 'alert' : undefined}>
          <h2>{loadError ? 'Seferler yüklenemedi' : 'Sana atanmış sefer yok'}</h2>
          <p>{loadError ?? 'Yeni bir sefer atandığında burada görünecek.'}</p>
          {loadError ? (
            <button type="button" className="btn-quiet" onClick={onReload}>
              Tekrar dene
            </button>
          ) : null}
        </article>
      )}

      {trip ? (
        <button
          type="button"
          className="cta"
          disabled={busy || (!started && trip.status !== 'scheduled')}
          onClick={onEnter}
        >
          <span>
            {trip.status === 'completed'
              ? 'Sefer tamamlandı'
              : trip.status === 'cancelled'
                ? 'Sefer iptal edildi'
                : started
                  ? 'Sefere dön'
                  : busy
                    ? 'Başlatılıyor…'
                    : 'Yolcu alımını başlat'}
          </span>
          <ArrowRight size={22} strokeWidth={2.4} aria-hidden />
        </button>
      ) : null}

      {lists.today.length ? (
        <section className="today-list" aria-label="Bugünkü seferler">
          <h2 className="eyebrow">Bugünkü seferlerin</h2>
          {lists.today.map((item) => (
            <TripRow key={item.id} trip={item} current={item.id === trip?.id} onSelect={onSelect} />
          ))}
        </section>
      ) : null}

      {lists.later.length ? (
        <section className="today-list" aria-label="Sonraki seferler">
          <h2 className="eyebrow">Sonraki seferlerin</h2>
          {lists.later.map((item) => (
            <TripRow
              key={item.id}
              trip={item}
              current={item.id === trip?.id}
              day={dayLabel(item.departureTime, now || Date.now(), true)}
              onSelect={onSelect}
            />
          ))}
        </section>
      ) : null}
    </section>
  );
}

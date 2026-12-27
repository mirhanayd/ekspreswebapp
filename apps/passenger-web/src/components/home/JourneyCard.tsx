'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpDown, CalendarDays, Check, MapPin } from 'lucide-react';
import type { RouteOption } from '@ekspres/database';
import { BottomSheet, SheetHeader } from '@/components/BottomSheet';
import { Calendar } from '@/components/Calendar';
import { useNav } from '@/components/nav/NavProvider';
import { addDays, dayDate, today as currentDay } from '@/lib/days';
import { formatDayMonth, formatLongDate, formatMonth } from '@/lib/format';
import { findRoute, searchHref } from '@/lib/search';

export type JourneyLocation = { id: string; name: string };
type Picker = null | 'origin' | 'destination' | 'date';

const LAST_ROUTE_KEY = 'ske-last-route';

/** The day in Türkiye, empty until mounted and renewed when the app is opened again the next day. */
function useToday() {
  const [day, setDay] = useState('');
  useEffect(() => {
    const update = () => setDay(currentDay());
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return day;
}

/**
 * The search card that overlaps the dark home header. Swapping origin and destination spins the
 * arrows half a turn while the two values slide past each other; Today/Tomorrow are one-tap dates
 * and the calendar covers the rest. It opens on the route searched last, or on one with trips.
 */
export function JourneyCard({
  locations,
  routes,
}: {
  locations: JourneyLocation[];
  routes: RouteOption[];
}) {
  const nav = useNav();
  const today = useToday();
  const [route, setRoute] = useState({
    originId: routes[0]?.originId ?? locations[0]?.id ?? '',
    destinationId: routes[0]?.destinationId ?? locations[1]?.id ?? '',
  });
  const [picked, setPicked] = useState('');
  const [picker, setPicker] = useState<Picker>(null);
  // 0 idle · 1 values leaving · 2 swapped, values waiting off-axis to settle back in
  const [phase, setPhase] = useState<0 | 1 | 2>(0);
  const [rotation, setRotation] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);

  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem(LAST_ROUTE_KEY) ?? 'null');
      const known = (id: unknown) => locations.some((location) => location.id === id);
      if (known(last?.originId) && known(last?.destinationId)) setRoute(last);
    } catch {
      // Without storage the card opens on the first route.
    }
  }, [locations]);

  const { originId, destinationId } = route;
  const origin = locations.find((location) => location.id === originId);
  const destination = locations.find((location) => location.id === destinationId);
  const tomorrow = today && addDays(today, 1);
  // Tomorrow until another day is picked, and again once the picked day is over.
  const date = picked && picked >= today ? picked : tomorrow;
  const otherDate = Boolean(date) && date !== today && date !== tomorrow;

  function swap() {
    if (phase) return;
    setRotation((current) => current + 180);
    setPhase(1);
    timers.current.push(
      window.setTimeout(() => {
        setRoute({ originId: destinationId, destinationId: originId });
        setPhase(2);
      }, 180),
      window.setTimeout(() => setPhase(0), 220),
    );
  }

  function choose(kind: 'origin' | 'destination', id: string) {
    setPicker(null);
    if (kind === 'destination') {
      setRoute({ originId: id === originId ? destinationId : originId, destinationId: id });
      return;
    }
    const kept = id === destinationId ? originId : destinationId;
    // A new origin keeps the destination if buses run between the two, else takes one they run to.
    const served = findRoute(routes, id, kept) ?? routes.find((item) => item.originId === id);
    setRoute({ originId: id, destinationId: served?.destinationId ?? kept });
  }

  function search() {
    try {
      localStorage.setItem(LAST_ROUTE_KEY, JSON.stringify(route));
    } catch {
      // Remembering the route is a convenience.
    }
    nav.push(searchHref({ ...route, date: date || undefined }));
  }

  /** Stops a ticket can be bought for come first; the others say why they lead nowhere. */
  function options(kind: 'origin' | 'destination') {
    const served = new Set(
      kind === 'origin'
        ? routes.map((item) => item.originId)
        : routes.filter((item) => item.originId === originId).map((item) => item.destinationId),
    );
    const list = locations.map((location) => ({ ...location, served: served.has(location.id) }));
    return [...list.filter((item) => item.served), ...list.filter((item) => !item.served)];
  }

  const valueStyle = (offset: number): React.CSSProperties => ({
    opacity: phase ? 0 : 1,
    transform: `translateY(${phase ? offset : 0}px)`,
    transition:
      phase === 2
        ? 'none'
        : phase === 1
          ? 'opacity 150ms ease, transform 180ms ease-in'
          : 'opacity 260ms ease, transform 380ms cubic-bezier(.22,1,.36,1)',
  });

  const days = [
    { day: today, label: 'Bugün' },
    { day: tomorrow, label: 'Yarın' },
  ];

  return (
    <>
      <div
        className="relative -mt-[104px] mx-4 flex flex-col gap-1 rounded-[28px] bg-white px-2 pb-3 pt-2"
        style={{ boxShadow: '0 24px 48px -16px rgba(22,23,27,.32), 0 2px 6px rgba(22,23,27,.06)' }}
      >
        <div className="relative flex flex-col">
          <span
            aria-hidden
            className="absolute left-[25px] top-10 h-[66px] w-0.5"
            style={{
              backgroundImage: 'linear-gradient(#C9C9C3 50%, transparent 50%)',
              backgroundSize: '2px 6px',
            }}
          />
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setPicker('origin')}
            className="flex h-[70px] items-center gap-[14px] rounded-[20px] border-0 bg-transparent pl-[18px] pr-[70px] text-left"
          >
            <span
              aria-hidden
              className="h-4 w-4 flex-none rounded-full border-[3px] border-sk-ink"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="eyebrow">Nereden</span>
              <span className="truncate text-lg font-bold" style={valueStyle(10)}>
                {origin?.name ?? 'Durak seç'}
              </span>
            </span>
          </button>
          <span aria-hidden className="ml-12 mr-[72px] h-px bg-[#ECECE8]" />
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setPicker('destination')}
            className="flex h-[70px] items-center gap-[14px] rounded-[20px] border-0 bg-transparent pl-[18px] pr-4 text-left"
          >
            <MapPin
              aria-hidden
              size={16}
              className="flex-none text-sk-brand"
              fill="currentColor"
              stroke="#fff"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="eyebrow">Nereye</span>
              <span className="truncate text-lg font-bold" style={valueStyle(-10)}>
                {destination?.name ?? 'Durak seç'}
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Kalkış ve varışı yer değiştir"
            onClick={swap}
            className="absolute right-[14px] top-1/2 -mt-6 grid h-12 w-12 place-items-center rounded-full border border-[#E1E1DE] bg-white text-sk-ink"
            style={{ boxShadow: '0 6px 14px rgba(22,23,27,.08)' }}
          >
            <ArrowUpDown
              size={20}
              strokeWidth={2.2}
              aria-hidden
              style={{
                transform: `rotate(${rotation}deg)`,
                transition: 'transform 560ms cubic-bezier(.34,1.56,.64,1)',
              }}
            />
          </button>
        </div>

        <div
          role="group"
          aria-label="Tarih"
          className="grid grid-cols-[1fr_1fr_60px] gap-2 px-1 pt-1.5"
        >
          {days.map(({ day, label }) => {
            const on = Boolean(day) && date === day;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(day)}
                className={`flex h-[52px] flex-col items-start justify-center gap-px rounded-2xl border-0 px-[14px] text-left transition-colors duration-[260ms] ${
                  on ? 'bg-sk-dark text-white' : 'bg-sk-bg text-sk-ink'
                }`}
              >
                <span className="text-[15px] font-extrabold">{label}</span>
                <span className="text-xs opacity-80">
                  {day ? formatDayMonth(dayDate(day)) : ' '}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            aria-label={
              otherDate
                ? `Tarih: ${formatLongDate(dayDate(date))}. Takvimden değiştir`
                : 'Takvimden tarih seç'
            }
            aria-pressed={otherDate}
            onClick={() => setPicker('date')}
            className={`grid h-[52px] place-items-center rounded-2xl border-0 transition-colors duration-[260ms] ${
              otherDate ? 'bg-sk-dark text-white' : 'bg-sk-bg text-sk-ink'
            }`}
          >
            {otherDate ? (
              <span className="flex flex-col items-center gap-px">
                <span className="text-[17px] font-extrabold leading-tight">
                  {Number(date.slice(8))}
                </span>
                <span className="text-xs opacity-80">{formatMonth(dayDate(date))}</span>
              </span>
            ) : (
              <CalendarDays size={20} strokeWidth={2} aria-hidden />
            )}
          </button>
        </div>

        <button type="button" onClick={search} className="btn btn-brand mx-1 mt-2.5">
          Sefer ara
          <ArrowRight size={20} strokeWidth={2.4} aria-hidden />
        </button>
      </div>

      {(['origin', 'destination'] as const).map((kind) => (
        <BottomSheet
          key={kind}
          open={picker === kind}
          onClose={() => setPicker(null)}
          label={kind === 'origin' ? 'Kalkış durağı seç' : 'Varış durağı seç'}
        >
          <div className="flex flex-col gap-3 px-5 pb-6 pt-[26px]">
            <SheetHeader
              title={kind === 'origin' ? 'Nereden' : 'Nereye'}
              onClose={() => setPicker(null)}
            />
            {locations.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {options(kind).map((location) => {
                  const on =
                    location.id === route[kind === 'origin' ? 'originId' : 'destinationId'];
                  return (
                    <li key={location.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => choose(kind, location.id)}
                        className="flex min-h-[58px] w-full items-center gap-3 border-0 border-b border-[#F0F0ED] bg-transparent px-1 py-2 text-left"
                      >
                        <MapPin
                          size={18}
                          aria-hidden
                          className={`flex-none ${on ? 'text-sk-brand' : 'text-sk-ink3'}`}
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span
                            className={`text-base font-bold ${location.served ? '' : 'text-sk-ink2'}`}
                          >
                            {location.name}
                          </span>
                          {location.served ? null : (
                            <span className="text-[13px] text-sk-ink3">
                              {kind === 'origin'
                                ? 'Buradan bilet satışı yok'
                                : 'Seçtiğin duraktan buraya sefer yok'}
                            </span>
                          )}
                        </span>
                        {on ? (
                          <Check
                            size={18}
                            strokeWidth={2.6}
                            aria-hidden
                            className="flex-none text-sk-brand"
                          />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p role="alert" className="m-0 py-4 text-[15px] leading-snug text-sk-ink2">
                Duraklar şu anda yüklenemedi. Bağlantını kontrol edip sayfayı yenile.
              </p>
            )}
          </div>
        </BottomSheet>
      ))}

      <BottomSheet open={picker === 'date'} onClose={() => setPicker(null)} label="Tarih seç">
        <div className="flex flex-col gap-3 px-5 pb-6 pt-[26px]">
          <SheetHeader title="Tarih seç" onClose={() => setPicker(null)} />
          {picker === 'date' ? (
            <Calendar
              value={date}
              onSelect={(day) => {
                setPicked(day);
                setPicker(null);
              }}
            />
          ) : null}
        </div>
      </BottomSheet>
    </>
  );
}

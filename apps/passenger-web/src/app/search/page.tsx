import Link from 'next/link';
import { ArrowRight, BusFront, CloudOff } from 'lucide-react';
import { transportService, type RouteOption } from '@ekspres/database';
import { BackButton } from '@/components/nav/BackButton';
import { Notice } from '@/components/Notice';
import { RetryButton } from '@/components/RetryButton';
import { DayStrip } from '@/components/search/DayStrip';
import { TripCard } from '@/components/search/TripCard';
import { dayDate, today as currentDay } from '@/lib/days';
import { formatLongDate, formatMonth, formatWeekday, placeShortName } from '@/lib/format';
import {
  findRoute,
  groupByDay,
  nearestDays,
  readSearch,
  searchHref,
  searchWindow,
  WINDOW_DAYS,
  type FoundTrip,
  type SearchQuery,
  type TripDay,
} from '@/lib/search';

export const metadata = { title: 'Sefer sonuçları' };
export const dynamic = 'force-dynamic';

const routeName = (origin: string, destination: string) =>
  `${placeShortName(origin)} → ${placeShortName(destination)}`;

/**
 * Trip list: a day strip under the route title, then one card per departure that fades up in
 * sequence. A card opens the seat map. One read covers every day on the strip, so an empty day can
 * say when the next bus leaves.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchQuery> }) {
  const today = currentDay();
  const { originId, destinationId, date: picked } = readSearch(await searchParams, today);
  const days = searchWindow(today, picked);

  let found: TripDay[] = [];
  let routes: RouteOption[] = [];
  let places: Array<{ id: string; name: string }> = [];
  let failed = false;
  try {
    const [trips, options, locations] = await Promise.all([
      transportService.getTrips({ originId, destinationId, date: days[0], days: WINDOW_DAYS }),
      transportService.getRouteOptions(),
      transportService.getLocations(),
    ]);
    found = groupByDay(trips as FoundTrip[]);
    routes = options;
    places = locations;
  } catch {
    failed = true;
  }

  const nameOf = (id?: string) => places.find((place) => place.id === id)?.name;
  const origin = nameOf(originId);
  const destination = nameOf(destinationId);
  const title = origin && destination ? routeName(origin, destination) : 'Tüm seferler';
  const served = !(originId && destinationId) || findRoute(routes, originId, destinationId);
  const shown = picked ? found.filter((group) => group.day === picked) : found;
  const tripsOn = (day: string) => found.find((group) => group.day === day)?.trips.length ?? 0;
  const href = (date?: string) => searchHref({ originId, destinationId, date });

  const strip = [
    { key: 'all', href: href(), top: `${WINDOW_DAYS} gün`, main: 'Tümü', quiet: false },
    ...days.map((day) => ({
      key: day,
      href: href(day),
      top: formatWeekday(dayDate(day)),
      main: String(Number(day.slice(8))),
      more: `${formatMonth(dayDate(day))}${failed ? '' : `, ${tripsOn(day) || 'hiç'} sefer`}`,
      quiet: !failed && !tripsOn(day),
    })),
  ];

  const card = (item: FoundTrip, index: number) => (
    <TripCard
      key={item.trip.id}
      item={item}
      index={index}
      route={routes.find((route) => route.id === item.route.id)}
    />
  );
  const dayGroups = (groups: TripDay[]) =>
    groups.map((group) => (
      <section key={group.day} className="flex flex-col gap-3" aria-labelledby={`gun-${group.day}`}>
        <h2 id={`gun-${group.day}`} className="m-0 mx-1 mt-2 text-[15px] font-extrabold">
          {formatLongDate(dayDate(group.day))}
        </h2>
        {group.trips.map(card)}
      </section>
    ));

  return (
    <div className="pb-8">
      <header className="sticky top-0 z-10 flex flex-col gap-3 bg-sk-bg px-4 pb-2.5 pt-3.5">
        <div className="flex items-center gap-3">
          <BackButton fallback="/" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="m-0 truncate text-lg font-extrabold">{title}</h1>
            <span className="text-[13px] text-sk-ink2">
              {picked ? formatLongDate(dayDate(picked)) : `Önümüzdeki ${WINDOW_DAYS} gün`} · 1 yolcu
            </span>
          </div>
        </div>
        {served ? <DayStrip days={strip} selected={picked ?? 'all'} /> : null}
      </header>

      <div className="flex flex-col gap-3 px-4 pt-1.5">
        {failed ? (
          <Notice
            icon={CloudOff}
            alert
            title="Seferler yüklenemedi"
            text="Bağlantıda bir sorun oldu. Biraz sonra tekrar dene."
          >
            <RetryButton />
          </Notice>
        ) : !served ? (
          <>
            <Notice
              icon={BusFront}
              title="Bu iki durak arasında bilet satışı yok"
              text="Bilet satılan hatlar aşağıda."
            />
            {routes.map((route) => (
              <Link
                key={route.id}
                href={searchHref({ ...route, date: picked })}
                className="surface flex min-h-[64px] items-center justify-between gap-3 px-4 text-inherit no-underline"
              >
                <span className="text-base font-extrabold">
                  {routeName(route.origin, route.destination)}
                </span>
                <ArrowRight size={18} aria-hidden className="text-sk-ink3" />
              </Link>
            ))}
          </>
        ) : shown.length ? (
          picked ? (
            shown[0].trips.map(card)
          ) : (
            dayGroups(shown)
          )
        ) : (
          <>
            <Notice
              icon={BusFront}
              title={picked ? 'Bu gün için sefer yok' : 'Yakında sefer yok'}
              text={
                found.length
                  ? 'En yakın seferleri aşağıya koyduk; üstteki şeritten başka bir gün de seçebilirsin.'
                  : 'Bu tarihler arasında açık sefer yok. Ana sayfadaki takvimden daha ileri bir gün seçebilirsin.'
              }
            >
              {found.length ? null : (
                <Link
                  href="/"
                  data-nav="back"
                  className="btn btn-brand h-12 text-base no-underline"
                >
                  Başka bir gün seç
                </Link>
              )}
            </Notice>
            {picked ? dayGroups(nearestDays(found, picked)) : null}
          </>
        )}
      </div>
    </div>
  );
}

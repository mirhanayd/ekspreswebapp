import type { AdminTrip, DriverRecord, FleetTrip } from './admin-types';
import {
  dayKey,
  formatLongDay,
  isClosedTrip,
  isOpenTrip,
  isRunningTrip,
  shiftDay,
  tripCode,
  tripsOverlap,
} from './trip-status';

export type TripPeriod = 'upcoming' | 'past';
export type TripFilter =
  'all' | 'scheduled' | 'boarding' | 'in_transit' | 'completed' | 'cancelled' | 'unassigned';

const MINUTE_MS = 60 * 1000;
/** A trip still at the platform this long after its time needs an explanation. */
const LATE_START_MINUTES = 15;
/** A trip still on the road this long after its planned arrival was probably never closed. */
const LATE_FINISH_MINUTES = 60;
/** After a day, a trip nobody started is history rather than something to act on. */
const FORGOTTEN_MINUTES = 24 * 60;
/** A vehicle silent for this long on a trip needs an operator's attention. */
export const SIGNAL_ALERT_SECONDS = 180;

const TURKISH_LETTERS: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};

/** Lets "yilmaz" find "Yılmaz", as the ticket search on the server does. */
export function plainText(value: string) {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (letter) => TURKISH_LETTERS[letter]!);
}

/** Today and later; a trip that is still running stays here however long ago it left. */
export function tripPeriod(trip: AdminTrip, now: Date): TripPeriod {
  return isRunningTrip(trip.status) || dayKey(trip.departureTime) >= dayKey(now)
    ? 'upcoming'
    : 'past';
}

/** Its time has passed and nobody started it. */
export function isLateToStart(trip: AdminTrip, now: Date) {
  const late = (now.getTime() - new Date(trip.departureTime).getTime()) / MINUTE_MS;
  return isOpenTrip(trip.status) && late >= LATE_START_MINUTES;
}

export function matchesFilter(trip: AdminTrip, filter: TripFilter) {
  if (filter === 'all') return true;
  if (filter === 'unassigned') return !trip.driverId && !isClosedTrip(trip.status);
  return trip.status === filter;
}

export function matchesSearch(trip: AdminTrip, query: string, driverName = '') {
  const words = plainText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = plainText(
    [
      trip.plateNumber,
      trip.plateNumber.replace(/\s/g, ''),
      trip.routeName,
      trip.originName,
      trip.destinationName,
      tripCode(trip.id),
      driverName,
    ].join(' '),
  );
  return words.every((word) => text.includes(word));
}

export function dayTitle(key: string, now: Date) {
  const today = dayKey(now);
  const date = formatLongDay(`${key}T12:00:00Z`);
  if (key === today) return `Bugün · ${date}`;
  if (key === shiftDay(today, 1)) return `Yarın · ${date}`;
  if (key === shiftDay(today, -1)) return `Dün · ${date}`;
  return date;
}

/** Trips under their Turkish day: the next departure first, or the latest one for the past. */
export function groupByDay(trips: AdminTrip[], period: TripPeriod, now: Date) {
  const direction = period === 'past' ? -1 : 1;
  const days = new Map<string, AdminTrip[]>();
  for (const trip of [...trips].sort(
    (a, b) => direction * a.departureTime.localeCompare(b.departureTime),
  )) {
    const key = dayKey(trip.departureTime);
    days.set(key, [...(days.get(key) ?? []), trip]);
  }
  return Array.from(days, ([key, items]) => ({
    key,
    title: dayTitle(key, now),
    trips: items,
  }));
}

/** Another open trip that has this bus at the same time; the server checks it again. */
export function busConflict(
  trips: AdminTrip[],
  plan: { busId: string; departureTime: Date; arrivalTime: Date },
  exceptTripId?: string,
) {
  return trips.find(
    (trip) =>
      trip.id !== exceptTripId &&
      trip.busId === plan.busId &&
      !isClosedTrip(trip.status) &&
      tripsOverlap(trip, plan),
  );
}

export type Attention = {
  tripId: string;
  kind: 'late' | 'unfinished' | 'unassigned' | 'inactive' | 'silent';
  trip: Pick<AdminTrip, 'originName' | 'destinationName' | 'departureTime' | 'plateNumber'>;
  /** Minutes late, minutes overdue, or minutes without a position; null when there was none. */
  minutes: number | null;
};

const URGENCY: Attention['kind'][] = ['late', 'silent', 'unfinished', 'inactive', 'unassigned'];

/** What an operator should look at first, most urgent on top. */
export function attentionList(
  trips: AdminTrip[],
  fleet: FleetTrip[],
  drivers: DriverRecord[],
  now: Date,
): Attention[] {
  const inactive = new Set(drivers.filter((item) => !item.isActive).map((item) => item.id));
  const minutesSince = (time: string) =>
    Math.floor((now.getTime() - new Date(time).getTime()) / MINUTE_MS);
  const items: Attention[] = [];
  const unfinished = new Set<string>();
  for (const trip of trips) {
    const late = minutesSince(trip.departureTime);
    const overdue = minutesSince(trip.arrivalTime);
    if (isLateToStart(trip, now) && overdue < FORGOTTEN_MINUTES) {
      items.push({ tripId: trip.id, kind: 'late', trip, minutes: late });
    } else if (trip.status === 'in_transit' && overdue >= LATE_FINISH_MINUTES) {
      unfinished.add(trip.id);
      items.push({ tripId: trip.id, kind: 'unfinished', trip, minutes: overdue });
    }
    if (isClosedTrip(trip.status) || overdue > 0) continue;
    if (!trip.driverId) {
      items.push({ tripId: trip.id, kind: 'unassigned', trip, minutes: null });
    } else if (inactive.has(trip.driverId)) {
      // An inactive account cannot sign in, so nobody would drive this trip.
      items.push({ tripId: trip.id, kind: 'inactive', trip, minutes: null });
    }
  }
  for (const trip of fleet) {
    // The driver's phone starts sending when the bus leaves, so silence before that is normal.
    if (trip.status !== 'in_transit' || unfinished.has(trip.tripId)) continue;
    if (trip.ageSeconds !== null && trip.ageSeconds < SIGNAL_ALERT_SECONDS) continue;
    items.push({
      tripId: trip.tripId,
      kind: 'silent',
      trip,
      minutes: trip.ageSeconds === null ? null : Math.floor(trip.ageSeconds / 60),
    });
  }
  return items.sort(
    (a, b) =>
      URGENCY.indexOf(a.kind) - URGENCY.indexOf(b.kind) ||
      a.trip.departureTime.localeCompare(b.trip.departureTime),
  );
}

import type { RouteOption } from '@ekspres/database';
import { addDays, dayOf, daysBetween, isDay } from './days';

/** Days on the strip above the results, which is also how far ahead one search looks. */
export const WINDOW_DAYS = 14;
const DAYS_BEFORE_A_LATE_PICK = 3;

export type FoundTrip = {
  trip: {
    id: string;
    status: string;
    departureTime: string;
    arrivalTime: string;
    basePrice: number;
  };
  route: { id: string; originId: string; destinationId: string };
  bus: { seatLayout?: unknown; totalSeats?: number };
  availableSeats: number;
};

export type TripDay = { day: string; trips: FoundTrip[] };

/** Two weeks from today, or around a later day so that the picked day is always on the strip. */
export function searchWindow(today: string, picked?: string) {
  const late = picked && daysBetween(today, picked) >= WINDOW_DAYS;
  const first = late ? addDays(picked, -DAYS_BEFORE_A_LATE_PICK) : today;
  return Array.from({ length: WINDOW_DAYS }, (_, index) => addDays(first, index));
}

/** Trips arrive soonest first; the groups and the trips in them keep that order. */
export function groupByDay(trips: FoundTrip[]): TripDay[] {
  const groups: TripDay[] = [];
  for (const trip of trips) {
    const day = dayOf(trip.trip.departureTime);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.trips.push(trip);
    else groups.push({ day, trips: [trip] });
  }
  return groups;
}

/** The days with trips closest to an empty one; later days first, since those can still be waited for. */
export function nearestDays(groups: TripDay[], day: string, count = 2) {
  const later = groups.filter((group) => group.day > day);
  const earlier = groups.filter((group) => group.day < day).reverse();
  return [...later, ...earlier].slice(0, count);
}

export const findRoute = (routes: RouteOption[], originId?: string, destinationId?: string) =>
  routes.find((route) => route.originId === originId && route.destinationId === destinationId);

export type SearchQuery = { originId?: string; destinationId?: string; date?: string };

export function searchHref({ originId, destinationId, date }: SearchQuery) {
  const params = new URLSearchParams();
  if (originId) params.set('originId', originId);
  if (destinationId) params.set('destinationId', destinationId);
  if (date) params.set('date', date);
  const query = params.toString();
  return query ? `/search?${query}` : '/search';
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What a search address asks for; a broken id or a day that is over is left out, not an error. */
export function readSearch(query: SearchQuery, today: string): SearchQuery {
  const id = (value?: string) => (value && UUID.test(value) ? value : undefined);
  return {
    originId: id(query.originId),
    destinationId: id(query.destinationId),
    date: isDay(query.date) && query.date >= today ? query.date : undefined,
  };
}

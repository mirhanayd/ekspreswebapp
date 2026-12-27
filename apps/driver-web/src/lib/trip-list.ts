import type { TripSummary } from '@/components/DriverProvider';
import { dayKey } from './format';

/** The driver's trips as Today shows them: what is running or leaves today, then later days. */
export function groupTrips<T extends Pick<TripSummary, 'id' | 'status' | 'departureTime'>>(
  trips: T[],
  now: number,
) {
  const today = dayKey(now);
  const running = (trip: T) => trip.status === 'boarding' || trip.status === 'in_transit';
  return {
    today: trips.filter((trip) => running(trip) || dayKey(trip.departureTime) === today),
    later: trips.filter(
      (trip) => !running(trip) && trip.status !== 'cancelled' && dayKey(trip.departureTime) > today,
    ),
  };
}

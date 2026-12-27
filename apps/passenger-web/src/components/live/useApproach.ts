'use client';

import { useMemo } from 'react';
import type { TrackingBootstrap } from '@ekspres/database';
import { toLngLat } from '@/lib/geo';
import type { LivePosition } from '@/lib/position';
import { minutesBetween } from '@/lib/format';
import {
  measureRoute,
  minutesLeft,
  projectOnRoute,
  timetableSpeed,
  type Point,
} from '@/lib/route-progress';

/** The road of a trip up to the passenger's own stop, measured once. */
export function useTripRoad({ routeGeometry, alighting, trip }: TrackingBootstrap) {
  return useMemo(() => {
    const route = routeGeometry.coordinates;
    const metrics = measureRoute(route);
    const [longitude, latitude] = route[route.length - 1];
    const stop: Point = toLngLat(alighting.coordinates) ?? { longitude, latitude };
    const stopKm = projectOnRoute(route, metrics, stop)?.travelledKm ?? metrics.totalKm;
    const planned = minutesBetween(trip.departureTime, trip.arrivalTime);
    return { route, metrics, stop, stopKm, timetableKph: timetableSpeed(metrics.totalKm, planned) };
  }, [alighting, routeGeometry, trip]);
}

export type TripRoad = ReturnType<typeof useTripRoad>;

/** How far the bus still is from the stop along the road; null until it has sent a position. */
export function useApproach(road: TripRoad, position: LivePosition | null) {
  return useMemo(() => {
    const on = position && projectOnRoute(road.route, road.metrics, position);
    if (!on) return null;
    const km = Math.max(0, road.stopKm - on.travelledKm);
    return {
      km,
      minutes: minutesLeft(km, position.speedKph, road.timetableKph),
      travelledKm: on.travelledKm,
    };
  }, [position, road]);
}

import { transportService, type TripSearch } from '@ekspres/database';

export function getLocations() {
  return transportService.getLocations();
}

export function getRoutes() {
  return transportService.getRoutes();
}

export function getTrips(search: TripSearch = {}) {
  return transportService.getTrips(search);
}

export function getTripDetails(tripId: string) {
  return transportService.getTripDetails(tripId);
}

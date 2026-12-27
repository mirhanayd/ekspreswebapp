import type { GeoJSONSource, Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import type { FleetTrip } from './admin-types';

const ROUTE_ACTIVE = '#B8261B';
const ROUTE_IDLE = '#8A96A8';
/** How soon to ask for the base map again when it could not be loaded. */
const BASE_MAP_RETRY_MS = 20_000;

export const MAP_TEXT = {
  'Map.Title': 'Canlı filo haritası',
  'Marker.Title': 'Araç',
  'NavigationControl.ZoomIn': 'Yakınlaştır',
  'NavigationControl.ZoomOut': 'Uzaklaştır',
  'AttributionControl.ToggleAttribution': 'Harita kaynakları',
};

const baseMapStyle = () =>
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

/** The routes on plain ground. It needs no network, so vehicles show without the base map. */
export function fleetStyle(): StyleSpecification {
  const line = (id: string, color: string, width: number, active?: boolean) => ({
    id,
    type: 'line' as const,
    source: 'fleet-routes',
    ...(active === undefined
      ? {}
      : { filter: ['==', ['get', 'active'], active] as ['==', ['get', string], boolean] }),
    layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const },
    paint: { 'line-color': color, 'line-width': width },
  });
  return {
    version: 8,
    sources: {
      'fleet-routes': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#EEF0F3' } },
      line('fleet-casing', '#FFFFFF', 8),
      line('fleet-idle', ROUTE_IDLE, 3, false),
      line('fleet-active', ROUTE_ACTIVE, 4.5, true),
    ],
  };
}

export function showRoutes(map: MapLibreMap, trips: FleetTrip[], selectedTripId: string | null) {
  map.getSource<GeoJSONSource>('fleet-routes')?.setData({
    type: 'FeatureCollection',
    features: trips.flatMap((trip) =>
      trip.routeGeometry
        ? [
            {
              type: 'Feature' as const,
              properties: { active: trip.tripId === selectedTripId },
              geometry: trip.routeGeometry,
            },
          ]
        : [],
    ),
  });
}

/** Slides the base map under the routes, and keeps asking while it cannot be loaded. */
export function loadBaseMap(map: MapLibreMap) {
  let loaded = false;
  let retry: number | undefined;
  const load = () => {
    window.clearTimeout(retry);
    if (loaded) return;
    map.setStyle(baseMapStyle(), {
      transformStyle: (previous, next) => {
        loaded = true;
        return {
          ...next,
          sources: { ...next.sources, 'fleet-routes': previous!.sources['fleet-routes']! },
          layers: [
            ...next.layers,
            ...previous!.layers.filter((layer) => layer.id.startsWith('fleet-')),
          ],
        };
      },
    });
  };
  map.on('error', () => {
    if (loaded) return; // A single missing tile; MapLibre asks for it again by itself.
    window.clearTimeout(retry);
    retry = window.setTimeout(load, BASE_MAP_RETRY_MS);
  });
  window.addEventListener('online', load);
  load();
  return () => {
    window.clearTimeout(retry);
    window.removeEventListener('online', load);
  };
}

/** Everything there is to see: the vehicles, or the whole route of one that sends no position. */
export function fleetCoordinates(trips: FleetTrip[]) {
  return trips.flatMap((trip) =>
    trip.latest
      ? [[trip.latest.longitude, trip.latest.latitude] as [number, number]]
      : ((trip.routeGeometry?.coordinates ?? []) as Array<[number, number]>),
  );
}

/** "12 sn", "3 dk", "2 sa": how old the last position is. */
export function signalAge(seconds: number) {
  if (seconds < 60) return `${seconds} sn`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} dk`;
  return `${Math.floor(seconds / 3600)} sa`;
}

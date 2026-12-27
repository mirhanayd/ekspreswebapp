import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import type { Coordinates } from './route-progress';

const BRAND = '#C8231B';
/** How soon to ask for the base map again when it could not be loaded. */
const BASE_MAP_RETRY_MS = 20_000;
/** Marks what belongs to the trip, so it stays when the base map slides under it. */
const TRIP = 'trip-';

export const MAP_TEXT = {
  'Map.Title': 'Sefer haritası',
  'AttributionControl.ToggleAttribution': 'Harita kaynakları',
};

const baseMapStyle = () =>
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

/** Closed ring `radiusKm` around `center`, for the 5 km and 1 km approach circles. */
export function circleRing(
  center: [number, number],
  radiusKm: number,
  steps = 72,
): Array<[number, number]> {
  const radians = Math.PI / 180;
  const angular = radiusKm / 6371.0088;
  const lon = center[0] * radians;
  const lat = center[1] * radians;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const bearing = (step / steps) * 2 * Math.PI;
    const pointLat = Math.asin(
      Math.sin(lat) * Math.cos(angular) + Math.cos(lat) * Math.sin(angular) * Math.cos(bearing),
    );
    const pointLon =
      lon +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angular) * Math.cos(lat),
        Math.cos(angular) - Math.sin(lat) * Math.sin(pointLat),
      );
    return [pointLon / radians, pointLat / radians];
  });
}

export const lineFeature = (coordinates: Coordinates) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates },
});

/** The route and the rings around the stop on plain ground; it needs no network to show. */
export function tripStyle(route: Coordinates, stop: [number, number]): StyleSpecification {
  const line = (id: string, source: string, color: string, width: number) => ({
    id,
    type: 'line' as const,
    source,
    layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const },
    paint: { 'line-color': color, 'line-width': width },
  });
  return {
    version: 8,
    sources: {
      'trip-rings': {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [5, 1].map((km) => ({
            type: 'Feature',
            properties: { km },
            geometry: { type: 'Polygon', coordinates: [circleRing(stop, km)] },
          })),
        },
      },
      'trip-done': { type: 'geojson', data: lineFeature([]) },
      'trip-todo': { type: 'geojson', data: lineFeature(route) },
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#ECECE6' } },
      {
        id: 'trip-near',
        type: 'fill',
        source: 'trip-rings',
        filter: ['==', ['get', 'km'], 1],
        paint: { 'fill-color': BRAND, 'fill-opacity': 0.06 },
      },
      {
        id: 'trip-ring',
        type: 'line',
        source: 'trip-rings',
        paint: {
          'line-color': BRAND,
          'line-width': 2,
          'line-opacity': 0.6,
          'line-dasharray': [3, 3],
        },
      },
      line('trip-done', 'trip-done', '#A9ACB2', 5),
      line('trip-casing', 'trip-todo', '#FFFFFF', 10),
      line('trip-todo', 'trip-todo', '#15161A', 5),
    ],
  };
}

/** Slides the base map under the trip, and keeps asking while it cannot be loaded. */
export function loadBaseMap(map: MapLibreMap) {
  let loaded = false;
  let retry: number | undefined;
  const load = () => {
    window.clearTimeout(retry);
    if (loaded) return;
    map.setStyle(baseMapStyle(), {
      transformStyle: (previous, next) => {
        loaded = true;
        const own = Object.entries(previous!.sources).filter(([id]) => id.startsWith(TRIP));
        return {
          ...next,
          sources: { ...next.sources, ...Object.fromEntries(own) },
          layers: [
            ...next.layers,
            ...previous!.layers.filter((layer) => layer.id.startsWith(TRIP)),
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

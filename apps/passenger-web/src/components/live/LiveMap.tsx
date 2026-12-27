'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Check, LocateFixed, Route } from 'lucide-react';
import { lineFeature, loadBaseMap, MAP_TEXT, tripStyle } from '@/lib/live-map';
import type { LivePosition } from '@/lib/position';
import { distanceKm, pointAtRouteKm, projectOnRoute, type Point } from '@/lib/route-progress';
import type { TripRoad } from './useApproach';

// Copied from maplibre-gl by scripts/copy-maplibre-worker.mjs; see the note there.
maplibregl.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');

/** From here on the bus and the stop fit on one screen that still shows the streets. */
const NEAR_KM = 25;
/** Further out the camera stays with the bus: villages and the next bends are readable. */
const ROAD_ZOOM = 10.6;
const STOP_ZOOM = 15.4;
const MOVE_MS = 900;
/** The row of buttons at the top, and the least of the map that a tall panel leaves visible. */
const TOP_INSET = 84;
const MIN_VIEW = 130;

/** The labels need room: zoomed out they would pile up on the stop. */
const LABEL_ZOOM = { 5: 9.8, 1: 11.6 } as const;
/** Half of the stop's name, which is centred under the pin. */
const NAME_INSET = 92;

type Camera = 'bus' | 'route' | 'free';
type Slots = Record<'bus' | 'stop' | 'name', HTMLElement> & { km: Partial<Record<5 | 1, Element>> };

const at = (point: Point): [number, number] => [point.longitude, point.latitude];

/**
 * The live map. The route, the 5 km and 1 km rings and the stop are drawn at once; the bus joins
 * with its first position and the base map when the network delivers it. The camera follows the bus
 * until the passenger moves the map, and comes back with one tap.
 */
export default function LiveMap({
  road,
  position,
  stopName,
  stopNote,
  named,
  bottomInset,
  sent,
  flash,
}: {
  road: TripRoad;
  position: LivePosition | null;
  stopName: string;
  stopNote: string;
  /** There is room for the stop's name under its pin. */
  named: boolean;
  /** Height of the panel that covers the lower part of the map. */
  bottomInset: number;
  /** Alerts that have gone out, which fills their label. */
  sent: Record<5 | 1, boolean>;
  /** A threshold is being passed right now. */
  flash: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const bus = useRef<maplibregl.Marker | null>(null);
  const [slots, setSlots] = useState<Slots | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [camera, setCamera] = useState<Camera>('bus');
  const [labels, setLabels] = useState({ 5: false, 1: false });
  const { route, metrics, stop, stopKm } = road;
  const longitude = position?.longitude;
  const latitude = position?.latitude;

  useEffect(() => {
    if (!container.current) return;
    const instance = new maplibregl.Map({
      container: container.current,
      style: tripStyle(route, at(stop)),
      center: at(stop),
      zoom: 8,
      attributionControl: { compact: true },
      locale: MAP_TEXT,
      // North stays up: a pinch easily turns the map, and nothing here would turn it back.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    // Without WebGL 2 MapLibre leaves a half-built map that cannot even be removed.
    if (!instance.painter) {
      setUnsupported(true);
      return;
    }
    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();
    map.current = instance;
    let stopLoading: (() => void) | undefined;

    const place = (point: Point, options?: maplibregl.MarkerOptions) => {
      const element = document.createElement('div');
      new maplibregl.Marker({ element, ...options }).setLngLat(at(point)).addTo(instance);
      return element;
    };
    instance.once('style.load', () => {
      const km: Slots['km'] = {};
      // A stop close to the start of the line has no 5 km point on the road.
      for (const distance of [5, 1] as const) {
        if (stopKm < distance) continue;
        km[distance] = place(pointAtRouteKm(route, metrics, stopKm - distance), {
          offset: [0, -30],
        });
      }
      setSlots({
        km,
        stop: place(stop, { anchor: 'bottom' }),
        name: place(stop, { anchor: 'top', offset: [0, 12] }),
        bus: document.createElement('div'),
      });
      stopLoading = loadBaseMap(instance);
    });

    // A finger on the map hands the camera to the passenger until they ask for the bus again.
    const release = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) setCamera('free');
    };
    const showLabels = () => {
      const zoom = instance.getZoom();
      const next = { 5: zoom >= LABEL_ZOOM[5], 1: zoom >= LABEL_ZOOM[1] };
      setLabels((now) => (now[5] === next[5] && now[1] === next[1] ? now : next));
    };
    instance.on('dragstart', release);
    instance.on('zoomstart', release);
    instance.on('zoom', showLabels);

    return () => {
      stopLoading?.();
      setSlots(null);
      bus.current = null;
      map.current = null;
      instance.remove();
    };
  }, [metrics, route, stop, stopKm]);

  /** Puts the camera where the current mode wants it, inside the part the panel leaves free. */
  const frame = useCallback(
    (duration: number) => {
      const instance = map.current;
      if (!instance || camera === 'free') return;
      const room = instance.getContainer().clientHeight - TOP_INSET;
      const bottom = Math.min(bottomInset, Math.max(0, room - MIN_VIEW));
      const fit = (points: Array<[number, number]>, maxZoom: number, side: number) =>
        instance.fitBounds(
          points.reduce(
            (bounds, point) => bounds.extend(point),
            new maplibregl.LngLatBounds(points[0], points[0]),
          ),
          {
            padding: { top: TOP_INSET + 24, bottom: bottom + 24, left: side, right: side },
            maxZoom,
            duration,
          },
        );
      if (camera === 'route' || longitude === undefined || latitude === undefined) {
        fit(route, 11, 48);
      } else if (distanceKm({ longitude, latitude }, stop) <= NEAR_KM) {
        fit([[longitude, latitude], at(stop)], STOP_ZOOM, NAME_INSET);
      } else {
        instance.easeTo({
          center: [longitude, latitude],
          zoom: ROAD_ZOOM,
          // Not `padding`: the map would keep it, and the whole route would no longer fit.
          offset: [0, (TOP_INSET - bottom) / 2],
          duration,
        });
      }
    },
    [bottomInset, camera, latitude, longitude, route, stop],
  );

  // The first look jumps into place; later ones travel there.
  const framed = useRef(false);
  useEffect(() => {
    if (!slots) {
      framed.current = false;
      return;
    }
    frame(framed.current ? MOVE_MS : 0);
    framed.current = true;
  }, [frame, slots]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !slots || longitude === undefined || latitude === undefined) return;
    const target: [number, number] = [longitude, latitude];
    const on = projectOnRoute(route, metrics, { longitude, latitude });
    const paint = (id: string, coordinates: Array<[number, number]>) =>
      instance.getSource<maplibregl.GeoJSONSource>(id)?.setData(lineFeature(coordinates));
    if (on) {
      paint('trip-done', [...route.slice(0, on.index + 1), target]);
      paint('trip-todo', [target, ...route.slice(on.index + 1)]);
    }

    if (!bus.current) {
      bus.current = new maplibregl.Marker({ element: slots.bus }).setLngLat(target);
      bus.current.addTo(instance);
      return;
    }
    // The marker drives to its new place together with the camera instead of jumping there.
    const marker = bus.current;
    const from = marker.getLngLat();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let next = 0;
    const drive = (time: number) => {
      const t = still ? 1 : Math.min(1, Math.max(0, time - start) / MOVE_MS);
      marker.setLngLat([
        from.lng + (target[0] - from.lng) * t,
        from.lat + (target[1] - from.lat) * t,
      ]);
      if (t < 1) next = requestAnimationFrame(drive);
    };
    next = requestAnimationFrame(drive);
    return () => cancelAnimationFrame(next);
  }, [latitude, longitude, metrics, route, slots]);

  useEffect(() => {
    if (!slots || !map.current?.getLayer('trip-ring')) return;
    map.current.setPaintProperty('trip-ring', 'line-opacity', flash ? 0.95 : 0.6);
    map.current.setPaintProperty('trip-ring', 'line-width', flash ? 4 : 2);
  }, [flash, slots]);

  const following = camera === 'bus' && position !== null;
  const label = (km: 5 | 1) =>
    slots?.km[km]
      ? createPortal(
          <span className="map-km" data-sent={sent[km]} data-shown={labels[km]}>
            {sent[km] ? <Check size={13} strokeWidth={3} aria-hidden /> : null}
            {km} km
          </span>,
          slots.km[km]!,
        )
      : null;

  return (
    <div
      className="live-map absolute inset-0"
      style={{ '--panel': `${bottomInset}px` } as React.CSSProperties}
    >
      {/* maplibre-gl.css makes its container position:relative, so the box around it fills the screen. */}
      <div
        ref={container}
        className="h-full w-full"
        role="region"
        aria-label="Canlı sefer haritası"
      />
      {unsupported ? (
        <p className="absolute inset-x-8 top-24 m-0 text-center text-sm leading-snug text-sk-ink2">
          Bu telefonun tarayıcısı haritayı açamıyor. Kalan yolu aşağıdan izleyebilirsin.
        </p>
      ) : null}
      {slots ? (
        <>
          {label(5)}
          {label(1)}
          {createPortal(
            <svg width="34" height="40" viewBox="0 0 34 40" aria-hidden className="map-pin">
              <path
                d="M17 39S32 26.5 32 15.5A15 15 0 0 0 2 15.5C2 26.5 17 39 17 39z"
                fill="#C8231B"
              />
              <circle cx="17" cy="15.5" r="6" fill="#fff" />
            </svg>,
            slots.stop,
          )}
          {createPortal(
            <span className="map-stop-name" data-shown={named && labels[5]}>
              <b>{stopName}</b>
              <span>{stopNote}</span>
            </span>,
            slots.name,
          )}
          {createPortal(
            <span className="map-bus" role="img" aria-label="Otobüs">
              <span className="map-bus-pulse" />
              <span
                className="map-bus-body"
                style={{ transform: `rotate(${position?.headingDeg ?? 0}deg)` }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden>
                  <path d="M12 3l7.5 17L12 15.5 4.5 20z" fill="#fff" />
                </svg>
              </span>
            </span>,
            slots.bus,
          )}
          <button
            type="button"
            onClick={() => setCamera(following || !position ? 'route' : 'bus')}
            hidden={!position && camera !== 'free'}
            className="map-camera"
          >
            {following || !position ? (
              <Route size={17} strokeWidth={2.4} aria-hidden />
            ) : (
              <LocateFixed size={17} strokeWidth={2.4} aria-hidden />
            )}
            {following || !position ? 'Tüm rota' : 'Otobüse dön'}
          </button>
        </>
      ) : null}
    </div>
  );
}

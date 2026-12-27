'use client';

import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Clock, Gauge, RefreshCw, TriangleAlert, Users } from 'lucide-react';
import type { FleetTrip } from '@/lib/admin-types';
import { PageHeader, StatusChip } from '@/components/ui';
import { request } from '@/lib/admin-client';
import {
  fleetCoordinates,
  fleetStyle,
  loadBaseMap,
  MAP_TEXT,
  showRoutes,
  signalAge,
} from '@/lib/fleet-map';
import { formatClock } from '@/lib/trip-status';

// Copied from maplibre-gl by scripts/copy-maplibre-worker.mjs; see the note there.
maplibregl.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');

export type FleetTripContext = {
  driverName: string | null;
  soldSeats: number;
  totalSeats: number;
};

const POLL_MS = 5_000;

const freshnessLabel: Record<FleetTrip['freshness'], string> = {
  live: 'Canlı',
  delayed: 'Gecikmeli',
  stale: 'Eski konum',
  offline: 'Konum yok',
};

const freshnessClass: Record<FleetTrip['freshness'], string> = {
  live: 'chip-live',
  delayed: 'chip-warn',
  stale: 'chip-warn',
  offline: 'chip-neutral',
};

// lucide "bus-front" outline, inlined because MapLibre markers are plain DOM nodes.
const BUS_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6 2 7"/><path d="M10 6h4"/><path d="m22 7-2-1"/><rect width="16" height="16" x="4" y="3" rx="2"/><path d="M4 11h16"/><path d="M8 15h.01"/><path d="M16 15h.01"/><path d="M6 19v2"/><path d="M18 21v-2"/></svg>';

function vehicleElement(plateNumber: string, onSelect: () => void) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'fleet-marker';
  element.innerHTML = `<span class="fleet-marker-body">${BUS_ICON}</span>`;
  const label = document.createElement('span');
  label.className = 'fleet-marker-plate';
  label.textContent = plateNumber;
  element.append(label);
  element.addEventListener('click', onSelect);
  return element;
}

export default function FleetMapView({
  initialTrips,
  context,
  initialTripId,
}: {
  initialTrips: FleetTrip[];
  context: Record<string, FleetTripContext>;
  initialTripId: string | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markers = useRef(new Map<string, maplibregl.Marker>());
  const [ready, setReady] = useState(false);
  const [trips, setTrips] = useState(initialTrips);
  const [unsupported, setUnsupported] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [chosenTripId, setChosenTripId] = useState(initialTripId);
  // A trip that has ended leaves the list; the first vehicle takes its place.
  const selected = trips.find((trip) => trip.tripId === chosenTripId) ?? trips[0] ?? null;
  const selectedTripId = selected?.tripId ?? null;

  useEffect(() => {
    if (!container.current) return;
    const placed = markers.current;
    const map = new maplibregl.Map({
      container: container.current,
      style: fleetStyle(),
      center: [41.2, 37.9],
      zoom: 7.4,
      attributionControl: { compact: true },
      locale: MAP_TEXT,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    // Without WebGL 2 MapLibre leaves a half-built map that cannot even be removed.
    if (!map.painter) {
      setUnsupported(true);
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;
    let stopLoading: (() => void) | undefined;
    map.once('style.load', () => {
      setReady(true);
      stopLoading = loadBaseMap(map);
    });
    return () => {
      stopLoading?.();
      placed.clear();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  const show = useCallback((shown: FleetTrip[], duration = 800) => {
    const [first, ...rest] = fleetCoordinates(shown);
    const map = mapRef.current;
    if (!map || !first) return;
    const bounds = rest.reduce(
      (value, point) => value.extend(point),
      new maplibregl.LngLatBounds(first, first),
    );
    // On wide screens the vehicle card covers the lower left corner.
    const card = map.getContainer().clientWidth > 640 ? 200 : 40;
    map.fitBounds(bounds, {
      padding: { top: 70, right: 60, bottom: card, left: 60 },
      maxZoom: 10,
      duration,
    });
  }, []);

  // Once: later the camera belongs to the operator.
  useEffect(() => {
    if (!ready) return;
    const linked = initialTrips.filter((trip) => trip.tripId === initialTripId);
    show(linked.length ? linked : initialTrips, 0);
  }, [initialTripId, initialTrips, ready, show]);

  useEffect(() => {
    if (ready && mapRef.current) showRoutes(mapRef.current, trips, selectedTripId);
  }, [ready, selectedTripId, trips]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const gone = new Set(Array.from(markers.current.keys()));
    for (const trip of trips) {
      if (!trip.latest) continue;
      gone.delete(trip.tripId);
      const point: [number, number] = [trip.latest.longitude, trip.latest.latitude];
      let marker = markers.current.get(trip.tripId);
      if (!marker) {
        marker = new maplibregl.Marker({
          element: vehicleElement(trip.plateNumber, () => setChosenTripId(trip.tripId)),
        });
        markers.current.set(trip.tripId, marker);
        marker.setLngLat(point).addTo(map);
      } else marker.setLngLat(point);
      const element = marker.getElement();
      const active = trip.tripId === selectedTripId;
      element.dataset.selected = String(active);
      element.dataset.fresh = String(trip.freshness === 'live' || trip.freshness === 'delayed');
      element.setAttribute(
        'aria-label',
        `${trip.plateNumber}, ${freshnessLabel[trip.freshness].toLocaleLowerCase('tr-TR')}`,
      );
      element.setAttribute('aria-pressed', String(active));
    }
    gone.forEach((tripId) => {
      markers.current.get(tripId)?.remove();
      markers.current.delete(tripId);
    });
  }, [ready, selectedTripId, trips]);

  const refresh = useCallback(async () => {
    try {
      setTrips(await request<FleetTrip[]>('fleet'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const poll = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [refresh]);

  const liveCount = trips.filter((trip) => trip.freshness === 'live').length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Canlı filo"
        title="Aktif araçlar"
        description="Yolcu alan ve yolda olan seferler. Konumlar 5 saniyede bir yenilenir."
        actions={
          <button
            type="button"
            onClick={() => {
              setRefreshing(true);
              void refresh().finally(() => setRefreshing(false));
            }}
            disabled={refreshing}
            className="ops-btn ops-btn-secondary"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`}
              aria-hidden
            />
            Yenile
          </button>
        }
      />

      {failed ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-card bg-[#FEF3C7] px-3 py-2 text-sm text-[#92400E]"
        >
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
          Konumlar yenilenemiyor. Ekranda son bilinen konumlar var.
        </p>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <section
          className="surface min-w-0 lg:max-h-[40rem] lg:overflow-y-auto"
          aria-label="Araç listesi"
        >
          <div className="flex items-center justify-between border-b border-adm-line px-4 py-3">
            <h2 className="text-sm font-semibold">Araçlar</h2>
            <span className="text-sm text-adm-muted">
              {liveCount} / {trips.length} canlı
            </span>
          </div>
          <ul className="divide-y divide-adm-line">
            {trips.map((trip) => {
              const active = trip.tripId === selectedTripId;
              return (
                <li key={trip.tripId}>
                  <button
                    type="button"
                    onClick={() => {
                      setChosenTripId(trip.tripId);
                      show([trip]);
                    }}
                    aria-pressed={active}
                    className={`block w-full px-4 py-3 text-left transition ${
                      active ? 'bg-adm-sel-bg' : 'hover:bg-adm-bg'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="plate">{trip.plateNumber}</span>
                      <span className={`chip-status ${freshnessClass[trip.freshness]}`}>
                        {freshnessLabel[trip.freshness]}
                      </span>
                    </span>
                    <span className="mt-2 block truncate text-sm font-medium">
                      {trip.originName} → {trip.destinationName}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-adm-muted">
                      {context[trip.tripId]?.driverName ?? 'Şoför atanmadı'} ·{' '}
                      {trip.ageSeconds === null
                        ? 'henüz konum yok'
                        : `${signalAge(trip.ageSeconds)} önce`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!trips.length ? (
            <p className="px-4 py-8 text-center text-sm text-adm-muted">
              Yolcu alan veya yolda olan sefer yok.
            </p>
          ) : null}
        </section>

        <div className="relative min-w-0">
          <div className="surface relative h-[22rem] overflow-hidden sm:h-[32rem] lg:h-[40rem]">
            <div ref={container} className="h-full w-full" />
            {unsupported ? (
              <p className="absolute inset-x-6 top-1/3 text-center text-sm text-adm-muted">
                Bu tarayıcı haritayı açamıyor. Araçları listeden izleyebilirsiniz.
              </p>
            ) : null}
            <span
              className={`absolute left-3 top-3 inline-flex h-8 items-center gap-2 rounded-full bg-white px-3 text-sm font-medium shadow-card ring-1 ring-adm-line ${
                liveCount && !failed ? 'text-[#166534]' : 'text-adm-muted'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${liveCount && !failed ? 'bg-[#22C55E]' : 'bg-ink-300'}`}
                aria-hidden
              />
              {failed ? 'Bağlantı yok' : liveCount ? `${liveCount} araç canlı` : 'Canlı konum yok'}
            </span>
          </div>
          {selected ? <VehicleCard trip={selected} info={context[selected.tripId]} /> : null}
        </div>
      </div>
    </div>
  );
}

function VehicleCard({ trip, info }: { trip: FleetTrip; info?: FleetTripContext }) {
  // An old speed would read as if the bus were still moving at it.
  const moving = trip.latest && (trip.freshness === 'live' || trip.freshness === 'delayed');
  return (
    <section
      aria-label={`${trip.plateNumber} ayrıntısı`}
      className="surface mt-3 p-4 shadow-lg sm:absolute sm:bottom-4 sm:left-4 sm:mt-0 sm:w-[21rem]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="plate text-sm">{trip.plateNumber}</span>
        <StatusChip status={trip.status} />
      </div>
      <p className="mt-3 font-medium">{info?.driverName ?? 'Şoför atanmadı'}</p>
      <p className="truncate text-sm text-adm-muted">
        {trip.originName} → {trip.destinationName}
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        <Metric icon={Gauge} label="Hız">
          {moving ? `${Math.round(trip.latest!.speedKph)} km/sa` : '—'}
        </Metric>
        <Metric icon={Users} label="Yolcu">
          {info ? `${info.soldSeats}/${info.totalSeats}` : '—'}
        </Metric>
        <Metric icon={Clock} label="Plan. varış">
          {formatClock(trip.arrivalTime)}
        </Metric>
      </dl>
      <p className="mt-2 text-xs text-adm-muted">
        {trip.ageSeconds === null
          ? 'Henüz konum gelmedi. Şoför telefonundan konum paylaşınca burada görünür.'
          : `Son konum ${signalAge(trip.ageSeconds)} önce`}
      </p>
      <Link
        href={`/operations/trips?trip=${trip.tripId}`}
        className="ops-btn ops-btn-primary mt-3 w-full"
      >
        Sefere git
      </Link>
    </section>
  );
}

function Metric({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Gauge;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-btn bg-adm-bg p-2.5">
      <dt className="flex items-center gap-1.5 text-xs text-adm-muted">
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
      </dt>
      <dd className="mt-0.5 truncate text-sm font-medium">{children}</dd>
    </div>
  );
}

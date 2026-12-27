'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import { formatTime, shortName } from '@/lib/format';
import { readMarks, withMarks, writeMarks, type PendingMarks } from '@/lib/pending-marks';
import type { SeatLayoutItem } from '@/lib/seat-plan';

export type RouteGeometry = { type: 'LineString'; coordinates: Array<[number, number]> };

export type DriverMapPosition = {
  longitude: number;
  latitude: number;
  speedKph: number;
  headingDeg: number;
  recordedAt: string;
};

export type Passenger = {
  ticketId: string;
  ticketNo: string;
  seatNo: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  boardingLocationId: string | null;
  alightingLocationId: string | null;
  boardingStatus: 'pending' | 'boarded' | 'alighted' | 'no_show';
};

export type Stop = {
  id: string;
  locationId: string;
  stopOrder: number;
  estimatedMinutesFromStart: number;
  location: { id: string; name: string; type: string; coordinates?: unknown };
};

export type Trip = {
  id: string;
  status: string;
  departureTime: string;
  arrivalTime: string;
  bus: {
    id: string;
    plateNumber: string;
    model: string | null;
    totalSeats?: number | null;
    seatLayout?: { layout?: string; items?: SeatLayoutItem[] } | null;
  };
  route: {
    id: string;
    name: string;
    originId: string;
    destinationId: string;
    origin: { id: string; name: string };
    destination: { id: string; name: string };
    geometry: RouteGeometry | null;
    stops: Stop[];
  };
  manifest: Passenger[];
  latestPosition: DriverMapPosition | null;
};

export type TripSummary = Omit<Trip, 'manifest' | 'latestPosition'> & {
  passengerSummary: { total: number; boarded: number; noShow: number };
};

export type DriverIdentity = { firstName: string; lastName: string; email: string };

type DriverContextValue = {
  driver: DriverIdentity | null;
  trips: TripSummary[];
  trip: Trip | null;
  loading: boolean;
  /** Whether the trips were read at least once, so "no trip" is a fact and not a failure. */
  loaded: boolean;
  message: string;
  /** What keeps positions from being sent, for example a phone clock that is wrong. */
  gpsMessage: string;
  notice: string;
  dismissNotice: () => void;
  sharing: boolean;
  statusBusy: boolean;
  /** Boarding marks made without signal that still have to reach the server. */
  unsentMarks: number;
  /** When the server last confirmed a position, in milliseconds. */
  lastLocationAt: number | null;
  latestPosition: DriverMapPosition | null;
  counts: { total: number; boarded: number; alighted: number; pending: number; noShow: number };
  // eslint-disable-next-line no-unused-vars
  switchTrip: (tripId: string) => Promise<void>;
  // eslint-disable-next-line no-unused-vars
  setTripStatus: (status: string) => Promise<boolean>;
  // eslint-disable-next-line no-unused-vars
  setPassengerStatus: (ticketId: string, status: Passenger['boardingStatus']) => Promise<boolean>;
  startLocationSharing: () => void;
  stopLocationSharing: () => void;
  reload: () => void;
  logout: () => Promise<void>;
};

const DriverContext = createContext<DriverContextValue | null>(null);

type ApiError = Error & { status?: number; code?: string };
type WakeLockSentinelLike = { release: () => Promise<void> };
type LocationFix = {
  longitude: number;
  latitude: number;
  speedKph: number;
  headingDeg: number;
  recordedAt: string;
};

const REFRESH_INTERVAL_MS = 20_000;
const LOCATION_INTERVAL_MS = 5_000;
/** A phone lying still may stop reporting; past this its position is asked for again. */
const QUIET_GPS_MS = 20_000;
/** On a dying connection a request can hang for minutes; past this it counts as "no signal". */
const REQUEST_TIMEOUT_MS = 15_000;

async function api<T>(path: string, init?: Parameters<typeof fetch>[1]): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/driver/${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
      cache: 'no-store',
      signal: AbortSignal.timeout?.(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw Object.assign(new Error('Bağlantı yok. İnterneti kontrol edip tekrar dene.'), {
      status: 0,
    });
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Object.assign(new Error(body.message || 'İşlem tamamlanamadı.'), {
      status: response.status,
      code: body.code,
    });
  }
  return response.json();
}

function statusOf(error: unknown) {
  return (error as ApiError | undefined)?.status;
}

/** No signal or a server hiccup: the same request can work a moment later. */
function isTransient(error: unknown) {
  const status = statusOf(error);
  return status === 0 || status === 429 || (status !== undefined && status >= 500);
}

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

const isOver = (trip: { status: string }) =>
  trip.status === 'completed' || trip.status === 'cancelled';

/** Pick the trip a driver most likely needs now: live → next upcoming → most recent. */
function preferredTrip(trips: TripSummary[]) {
  const live = trips.find((item) => item.status === 'in_transit' || item.status === 'boarding');
  if (live) return live;
  const open = trips.filter((item) => item.status === 'scheduled');
  const now = Date.now();
  const upcoming = open.find((item) => new Date(item.arrivalTime).getTime() >= now);
  const finished = trips.filter((item) => item.status === 'completed');
  return (
    upcoming || open[open.length - 1] || finished[finished.length - 1] || trips[trips.length - 1]
  );
}

export function DriverProvider({
  children,
  driver = null,
}: Readonly<{ children: React.ReactNode; driver?: DriverIdentity | null }>) {
  const pathname = usePathname();
  const [trips, setTrips] = useState<TripSummary[]>([]);
  // As the server last reported it; `trip` below adds the marks that are still on their way.
  const [savedTrip, setSavedTrip] = useState<Trip | null>(null);
  const [marks, setMarks] = useState<PendingMarks>({});
  const [unsentMarks, setUnsentMarks] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [gpsMessage, setGpsMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [sharing, setSharing] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [lastLocationAt, setLastLocationAt] = useState<number | null>(null);
  const [latestPosition, setLatestPosition] = useState<DriverMapPosition | null>(null);
  const watchId = useRef<number | null>(null);
  const sendTimer = useRef<number | undefined>(undefined);
  /** The newest position that has not reached the server yet. */
  const unsentFix = useRef<LocationFix | null>(null);
  const sendingFix = useRef(false);
  const lastFixAt = useRef(0);
  /** A bus that stands still has no heading; it keeps pointing where it was going. */
  const lastHeading = useRef(0);
  const lastSentAt = useRef(0);
  const sharingTripId = useRef<string | null>(null);
  const currentTrip = useRef<Trip | null>(null);
  const marksRef = useRef<PendingMarks>({});
  /** One request at a time per passenger, so an earlier mark can never overwrite a later one. */
  const markQueue = useRef(new Map<string, Promise<boolean>>());
  /** Counts confirmed marks, to spot a refresh that was read before one of them was saved. */
  const marksSaved = useRef(0);
  const wakeLock = useRef<WakeLockSentinelLike | null>(null);
  // These pages work without a trip, and a temporary password cannot read any.
  const idle = pathname === '/login' || pathname === '/password';

  const trip = useMemo(
    () => savedTrip && { ...savedTrip, manifest: withMarks(savedTrip.manifest, marks) },
    [marks, savedTrip],
  );

  const signOutExpired = useCallback(() => {
    // GET clears the httpOnly cookie server-side, so middleware cannot bounce back to '/'.
    window.location.replace('/api/auth/logout');
  }, []);

  /** Sends the driver to where an access problem is solved; true when it was one. */
  const accessLost = useCallback(
    (error: unknown) => {
      if ((error as ApiError | undefined)?.code === 'PASSWORD_CHANGE_REQUIRED') {
        window.location.replace('/password');
        return true;
      }
      if (statusOf(error) !== 401) return false;
      signOutExpired();
      return true;
    },
    [signOutExpired],
  );

  const releaseWakeLock = useCallback(() => {
    void wakeLock.current?.release().catch(() => undefined);
    wakeLock.current = null;
  }, []);

  const requestWakeLock = useCallback(async () => {
    const nav = navigator as Navigator & {
      // eslint-disable-next-line no-unused-vars
      wakeLock?: { request: (...args: ['screen']) => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock || wakeLock.current) return;
    try {
      wakeLock.current = await nav.wakeLock.request('screen');
    } catch {
      wakeLock.current = null;
    }
  }, []);

  const stopLocationSharing = useCallback(() => {
    if (watchId.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId.current);
    }
    window.clearInterval(sendTimer.current);
    watchId.current = null;
    sharingTripId.current = null;
    unsentFix.current = null;
    setSharing(false);
    setGpsMessage('');
    releaseWakeLock();
  }, [releaseWakeLock]);

  const replaceMarks = useCallback((tripId: string, next: PendingMarks) => {
    marksRef.current = next;
    setMarks(next);
    writeMarks(tripId, next);
  }, []);

  const showTrip = useCallback(
    (detail: Trip | null) => {
      if (detail && detail.id !== currentTrip.current?.id) {
        const saved = readMarks(detail.id);
        replaceMarks(detail.id, saved);
        setUnsentMarks(Object.keys(saved).length);
      }
      currentTrip.current = detail;
      setSavedTrip(detail);
    },
    [replaceMarks],
  );

  const loadTrip = useCallback(
    async (tripId: string) => {
      const savedBefore = marksSaved.current;
      const detail = await api<Trip>(`trips/${tripId}`);
      // Read before a mark was saved: showing it would undo that mark until the next refresh.
      if (marksSaved.current !== savedBefore && currentTrip.current?.id === tripId) return;
      showTrip(detail);
      setLatestPosition((current) =>
        sharingTripId.current === detail.id && current ? current : detail.latestPosition,
      );
    },
    [showTrip],
  );

  /** Sends one mark. False only when the server refused it; without signal it stays queued. */
  const deliverMark = useCallback(
    async (tripId: string, ticketId: string) => {
      const status = marksRef.current[ticketId];
      if (!status) return true;
      const forget = () => {
        // A newer mark for the same passenger is on its way by itself.
        if (marksRef.current[ticketId] !== status || currentTrip.current?.id !== tripId) return;
        const { [ticketId]: _sent, ...rest } = marksRef.current;
        void _sent;
        replaceMarks(tripId, rest);
        setUnsentMarks((count) => Math.min(count, Object.keys(rest).length));
      };
      try {
        await api(`trips/${tripId}/passengers/${ticketId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
      } catch (error) {
        if (accessLost(error)) return false;
        if (isTransient(error)) {
          setUnsentMarks(Object.keys(marksRef.current).length);
          return true;
        }
        forget();
        setMessage(messageOf(error, 'Yolcu durumu güncellenemedi.'));
        return false;
      }
      marksSaved.current += 1;
      if (currentTrip.current?.id === tripId) {
        currentTrip.current = {
          ...currentTrip.current,
          manifest: withMarks(currentTrip.current.manifest, { [ticketId]: status }),
        };
        setSavedTrip(currentTrip.current);
      }
      forget();
      return true;
    },
    [accessLost, replaceMarks],
  );

  const sendMark = useCallback(
    (tripId: string, ticketId: string) => {
      const queue = markQueue.current;
      const sent = (queue.get(ticketId) ?? Promise.resolve(true)).then(() =>
        deliverMark(tripId, ticketId),
      );
      queue.set(ticketId, sent);
      return sent.finally(() => {
        if (queue.get(ticketId) === sent) queue.delete(ticketId);
      });
    },
    [deliverMark],
  );

  /** Tries everything that is still queued; true when nothing is left. */
  const flushMarks = useCallback(async () => {
    const tripId = currentTrip.current?.id;
    if (!tripId) return true;
    await Promise.all(Object.keys(marksRef.current).map((ticketId) => sendMark(tripId, ticketId)));
    return Object.keys(marksRef.current).length === 0;
  }, [sendMark]);

  const load = useCallback(
    async (background = false) => {
      try {
        await flushMarks();
        const assigned = await api<TripSummary[]>('trips');
        setTrips(assigned);
        setLoaded(true);
        const previous = currentTrip.current;
        // A finished trip gives way to the next one instead of staying on the Today card.
        const keep = assigned.find((item) => item.id === previous?.id && !isOver(item));
        const target = keep || preferredTrip(assigned);
        if (previous && !isOver(previous) && !keep) {
          if (sharingTripId.current) stopLocationSharing();
          const now = assigned.find((item) => item.id === previous.id)?.status;
          const name = `${shortName(previous.route.origin.name)} → ${shortName(previous.route.destination.name)} ${formatTime(previous.departureTime)} seferi`;
          setNotice(
            now === 'cancelled'
              ? `${name} iptal edildi.`
              : now === 'completed'
                ? `${name} tamamlandı.`
                : `${name} artık sana atanmış değil.`,
          );
        }
        if (target) await loadTrip(target.id);
        else showTrip(null);
        if (!background) setMessage('');
        // Marks left over from a closed page are only known once their trip is shown.
        if (target && target.id !== previous?.id) void flushMarks();
      } catch (error) {
        if (accessLost(error)) return;
        if (statusOf(error) === 403 && !currentTrip.current) {
          stopLocationSharing();
          signOutExpired();
          return;
        }
        // Background refresh failures (e.g. weak signal) must not wipe a working screen.
        if (!background || statusOf(error) !== 0) {
          setMessage(messageOf(error, 'Seferler yüklenemedi.'));
        }
      } finally {
        setLoading(false);
      }
    },
    [accessLost, flushMarks, loadTrip, showTrip, signOutExpired, stopLocationSharing],
  );

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (idle) return;
    void loadRef.current();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadRef.current(true);
    }, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [idle]);

  useEffect(
    () => () => {
      if (watchId.current !== null && navigator.geolocation)
        navigator.geolocation.clearWatch(watchId.current);
      window.clearInterval(sendTimer.current);
      void wakeLock.current?.release().catch(() => undefined);
    },
    [],
  );

  useEffect(() => {
    if (idle) return;
    // Browsers drop the screen wake lock when the tab is hidden; re-acquire on return.
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        if (sharingTripId.current) void requestWakeLock();
        void loadRef.current(true);
      }
    };
    const onOnline = () => void loadRef.current(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [idle, requestWakeLock]);

  const counts = useMemo(() => {
    const manifest = trip?.manifest || [];
    return {
      total: manifest.length,
      boarded: manifest.filter((item) => item.boardingStatus === 'boarded').length,
      alighted: manifest.filter((item) => item.boardingStatus === 'alighted').length,
      pending: manifest.filter((item) => item.boardingStatus === 'pending').length,
      noShow: manifest.filter((item) => item.boardingStatus === 'no_show').length,
    };
  }, [trip]);

  const setTripStatus = useCallback(
    async (status: string) => {
      if (!trip || statusBusy) return false;
      if (trip.status === status) return true;
      setMessage('');
      setNotice('');
      setStatusBusy(true);
      try {
        // The server takes no marks for a finished trip, so they have to arrive first.
        if (status === 'completed' && !(await flushMarks())) {
          setMessage('Bağlantı yok. Yolcu işaretlemeleri gönderilince seferi bitirebilirsin.');
          return false;
        }
        await api(`trips/${trip.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
        if (currentTrip.current?.id === trip.id) {
          currentTrip.current = { ...currentTrip.current, status };
          setSavedTrip(currentTrip.current);
        }
        if (status === 'completed' && sharingTripId.current === trip.id) stopLocationSharing();
        await loadRef.current(true);
        return true;
      } catch (error) {
        if (!accessLost(error)) setMessage(messageOf(error, 'Sefer durumu güncellenemedi.'));
        return false;
      } finally {
        setStatusBusy(false);
      }
    },
    [accessLost, flushMarks, statusBusy, stopLocationSharing, trip],
  );

  const setPassengerStatus = useCallback(
    (ticketId: string, status: Passenger['boardingStatus']) => {
      const tripId = currentTrip.current?.id;
      if (!tripId) return Promise.resolve(false);
      setMessage('');
      replaceMarks(tripId, { ...marksRef.current, [ticketId]: status });
      return sendMark(tripId, ticketId);
    },
    [replaceMarks, sendMark],
  );

  /** Sends the newest position; what could not be sent is tried again on the next tick. */
  const sendFix = useCallback(async () => {
    const fix = unsentFix.current;
    const tripId = sharingTripId.current;
    if (!fix || !tripId || sendingFix.current) return;
    if (Date.now() - lastSentAt.current < LOCATION_INTERVAL_MS - 250) return;
    lastSentAt.current = Date.now();
    sendingFix.current = true;
    try {
      const saved = await api<DriverMapPosition>(`trips/${tripId}/location`, {
        method: 'POST',
        body: JSON.stringify(fix),
      });
      if (sharingTripId.current !== tripId) return;
      if (unsentFix.current === fix) unsentFix.current = null;
      setGpsMessage('');
      setLastLocationAt(Date.now());
      setLatestPosition(saved);
    } catch (error) {
      if (sharingTripId.current !== tripId || isTransient(error)) return;
      unsentFix.current = null;
      if (accessLost(error)) {
        stopLocationSharing();
        return;
      }
      const status = statusOf(error);
      if (status === 403 || status === 409) {
        // The trip was closed or given to someone else; the refresh finds out which and says so.
        stopLocationSharing();
        void loadRef.current(true);
        return;
      }
      setGpsMessage(messageOf(error, 'Konum gönderilemedi.'));
    } finally {
      sendingFix.current = false;
    }
  }, [accessLost, stopLocationSharing]);

  const startLocationSharing = useCallback(() => {
    if (!trip || watchId.current !== null) return;
    if (isOver(trip)) {
      setMessage('Kapanmış sefer için konum paylaşılamaz.');
      return;
    }
    if (!navigator.geolocation) {
      setMessage('Bu cihaz konum paylaşımını desteklemiyor.');
      return;
    }
    if (!window.isSecureContext) {
      setMessage('Konum paylaşımı için uygulamayı https bağlantısıyla aç.');
      return;
    }
    setMessage('');
    setNotice('');
    const tripId = trip.id;
    sharingTripId.current = tripId;
    lastSentAt.current = 0;
    lastFixAt.current = Date.now();
    lastHeading.current = trip.latestPosition?.headingDeg ?? 0;
    setLastLocationAt(null);
    const onPosition = ({ coords, timestamp }: GeolocationPosition) => {
      // The trip id is captured per sharing session so switching trips can never leak GPS.
      if (sharingTripId.current !== tripId) return;
      if (typeof coords.heading === 'number' && Number.isFinite(coords.heading)) {
        lastHeading.current = coords.heading % 360;
      }
      lastFixAt.current = Date.now();
      unsentFix.current = {
        longitude: coords.longitude,
        latitude: coords.latitude,
        speedKph: Math.min(180, Math.max(0, (coords.speed || 0) * 3.6)),
        headingDeg: lastHeading.current,
        recordedAt: new Date(timestamp).toISOString(),
      };
      void sendFix();
    };
    const onError = (error: GeolocationPositionError) => {
      if (sharingTripId.current !== tripId) return;
      if (error.code === error.PERMISSION_DENIED) {
        stopLocationSharing();
        setMessage('Konum izni verilmedi. Canlı takip için tarayıcının konum iznini aç.');
        return;
      }
      // Timeouts / weak signal are transient; keep the watch alive and just inform.
      setGpsMessage('GPS sinyali zayıf, konum bekleniyor.');
    };
    watchId.current = navigator.geolocation.watchPosition(onPosition, onError, {
      enableHighAccuracy: true,
      maximumAge: 3000,
      timeout: 20000,
    });
    sendTimer.current = window.setInterval(() => {
      if (Date.now() - lastFixAt.current > QUIET_GPS_MS) {
        lastFixAt.current = Date.now();
        navigator.geolocation.getCurrentPosition(onPosition, onError, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 15000,
        });
      }
      void sendFix();
    }, LOCATION_INTERVAL_MS);
    setSharing(true);
    void requestWakeLock();
  }, [requestWakeLock, sendFix, stopLocationSharing, trip]);

  const switchTrip = useCallback(
    async (tripId: string) => {
      if (sharingTripId.current && sharingTripId.current !== tripId) {
        if (!window.confirm('Konum paylaşımı bu sefer için durdurulacak. Devam edilsin mi?'))
          return;
        stopLocationSharing();
      }
      setMessage('');
      setNotice('');
      try {
        if (!(await flushMarks())) {
          setMessage('Bağlantı yok. Yolcu işaretlemeleri gönderilince diğer sefere geçebilirsin.');
          return;
        }
        await loadTrip(tripId);
      } catch (error) {
        if (accessLost(error)) return;
        setMessage(messageOf(error, 'Sefer açılamadı.'));
        void loadRef.current(true);
      }
    },
    [accessLost, flushMarks, loadTrip, stopLocationSharing],
  );

  const reload = useCallback(() => {
    setNotice('');
    setLoading(true);
    void loadRef.current();
  }, []);

  const dismissNotice = useCallback(() => setNotice(''), []);

  const logout = useCallback(async () => {
    stopLocationSharing();
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.location.replace('/login');
  }, [stopLocationSharing]);

  const value = useMemo(
    () => ({
      driver,
      trips,
      trip,
      loading,
      loaded,
      message,
      gpsMessage,
      notice,
      dismissNotice,
      sharing,
      statusBusy,
      unsentMarks,
      lastLocationAt,
      latestPosition,
      counts,
      switchTrip,
      setTripStatus,
      setPassengerStatus,
      startLocationSharing,
      stopLocationSharing,
      reload,
      logout,
    }),
    [
      counts,
      dismissNotice,
      driver,
      gpsMessage,
      lastLocationAt,
      latestPosition,
      loaded,
      loading,
      logout,
      message,
      notice,
      reload,
      setPassengerStatus,
      setTripStatus,
      sharing,
      startLocationSharing,
      statusBusy,
      stopLocationSharing,
      switchTrip,
      trip,
      trips,
      unsentMarks,
    ],
  );

  return <DriverContext.Provider value={value}>{children}</DriverContext.Provider>;
}

export function useDriver() {
  const context = useContext(DriverContext);
  if (!context) throw new Error('useDriver must be used inside DriverProvider');
  return context;
}

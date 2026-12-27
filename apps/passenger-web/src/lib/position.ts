import type { TrackingPosition } from '@ekspres/database';

/** A bus position together with the moment it was true on this phone's own clock. */
export type LivePosition = Pick<
  TrackingPosition,
  'longitude' | 'latitude' | 'speedKph' | 'headingDeg' | 'recordedAt'
> & { at: number };

/** The server keeps one position every half minute, so a minute without a newer one is normal. */
const LIVE_SECONDS = 60;
/** After this long the remaining minutes would be a guess. */
const STALE_SECONDS = 5 * 60;

/** `ageSeconds` comes from the server: this phone's clock may be minutes off the driver's. */
export function received(position: TrackingPosition, ageSeconds: number): LivePosition {
  const { longitude, latitude, speedKph, headingDeg, recordedAt } = position;
  const at = Date.now() - ageSeconds * 1000;
  return { longitude, latitude, speedKph, headingDeg, recordedAt, at };
}

/** Answers can overtake each other; an older position never replaces the one on screen. */
export function newer(current: LivePosition | null, next: LivePosition) {
  return !current || Date.parse(next.recordedAt) >= Date.parse(current.recordedAt) ? next : current;
}

export type Freshness = { level: 'live' | 'late' | 'stale' | 'none'; label: string };

/** What the pill next to the plate says: how far the position on screen can be trusted. */
export function freshness(position: LivePosition | null, now: number, online: boolean): Freshness {
  if (!position) {
    return { level: 'none', label: online ? 'Konum bekleniyor' : 'Bağlantı yok' };
  }
  const seconds = Math.max(0, Math.floor((now - position.at) / 1000));
  if (seconds <= LIVE_SECONDS) return { level: 'live', label: 'CANLI' };
  const minutes = Math.floor(seconds / 60);
  const age = minutes < 60 ? `${minutes} dk önce` : `${Math.floor(minutes / 60)} sa önce`;
  return {
    level: seconds <= STALE_SECONDS ? 'late' : 'stale',
    label: online ? age : `Bağlantı yok · ${age}`,
  };
}

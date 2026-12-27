/** After this long without a confirmed position the driver has to know about it. */
const STALE_AFTER_MS = 60_000;

/**
 * What the driver can rely on. Only a position the server has confirmed counts as live: the phone
 * knowing where it is does not mean that passengers can see the bus.
 */
export function gpsStatus({
  sharing,
  lastLocationAt,
  now,
}: {
  sharing: boolean;
  lastLocationAt: number | null;
  now: number;
}): { state: 'off' | 'waiting' | 'live' } | { state: 'stale'; minutes: number } {
  if (!sharing) return { state: 'off' };
  if (lastLocationAt === null) return { state: 'waiting' };
  const age = now - lastLocationAt;
  return age > STALE_AFTER_MS
    ? { state: 'stale', minutes: Math.floor(age / 60_000) }
    : { state: 'live' };
}

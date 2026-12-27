'use client';

import { useEffect, useMemo, useState } from 'react';
import type { TrackingBootstrap, TrackingPosition } from '@ekspres/database';
import { freshness, newer, received, type LivePosition } from '@/lib/position';
import { request, type RequestError } from '@/lib/request';

/** The server is asked this often while no live channel is open, and rarely as a check otherwise. */
const POLL_MS = 15_000;
const CONNECTED_POLL_MS = 60_000;
/** The poll covers a missing channel, so reconnecting can take its time. */
const REALTIME_RETRY_MS = 60_000;

/** Why the screen stopped following the bus. */
export type TrackingEnd = 'finished' | 'cancelled' | 'signed-out';

type Answer = { latestPosition: (TrackingPosition & { ageSeconds: number }) | null };

/**
 * Follows the bus of one ticket. Positions arrive over the ticket's own realtime channel when there
 * is one, and by asking the server in any case, so a missing provider or a broken connection only
 * makes them later.
 */
export function useLivePosition(
  { ticketId, trip, latestPosition, realtime }: TrackingBootstrap,
  { channel: listen = true }: { channel?: boolean } = {},
) {
  const [position, setPosition] = useState<LivePosition | null>(() =>
    latestPosition ? received(latestPosition, latestPosition.ageSeconds) : null,
  );
  const [ended, setEnded] = useState<TrackingEnd | null>(null);
  const [online, setOnline] = useState(true);
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const over = ended !== null;

  useEffect(() => {
    if (over) return;
    let stopped = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const answer = await request<Answer>(`tracking/tickets/${ticketId}/position`);
        if (stopped) return;
        setOnline(true);
        const latest = answer.latestPosition;
        if (latest) setPosition((current) => newer(current, received(latest, latest.ageSeconds)));
      } catch (cause) {
        if (stopped) return;
        const { status, code } = cause as RequestError;
        if (code === 'TRIP_FINISHED') setEnded('finished');
        else if (code === 'TICKET_INACTIVE') setEnded('cancelled');
        else if (status === 401) setEnded('signed-out');
        else setOnline(status !== undefined && status < 500);
      }
    };
    const lost = () => setOnline(false);
    void ask();
    const timer = window.setInterval(ask, connected ? CONNECTED_POLL_MS : POLL_MS);
    document.addEventListener('visibilitychange', ask);
    window.addEventListener('online', ask);
    window.addEventListener('offline', lost);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
      window.removeEventListener('online', ask);
      window.removeEventListener('offline', lost);
    };
  }, [connected, over, ticketId]);

  useEffect(() => {
    if (over || !listen) return;
    let stopped = false;
    let close = () => {};
    void import('ably/promises')
      .then(({ Realtime }) => {
        if (stopped) return;
        const client = new Realtime({
          authUrl: realtime.authUrl,
          authMethod: 'POST',
          echoMessages: false,
          disconnectedRetryTimeout: REALTIME_RETRY_MS,
          suspendedRetryTimeout: REALTIME_RETRY_MS,
        });
        close = () => client.close();
        client.connection.on((change) => setConnected(change.current === 'connected'));
        const onMessage = ({ data }: { data: unknown }) => {
          const next = (typeof data === 'string' ? JSON.parse(data) : data) as TrackingPosition;
          if (next.tripId !== trip.id) return;
          setPosition((current) => newer(current, received(next, 0)));
        };
        return client.channels.get(realtime.channel).subscribe('location', onMessage);
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
      setConnected(false);
      close();
    };
  }, [listen, over, realtime.authUrl, realtime.channel, trip.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const signal = useMemo(() => freshness(position, now, online), [now, online, position]);
  return { position, signal, ended };
}

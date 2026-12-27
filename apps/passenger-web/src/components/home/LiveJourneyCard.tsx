'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { Bell, ChevronRight } from 'lucide-react';
import type { TrackingBootstrap } from '@ekspres/database';
import { useApproach, useTripRoad } from '@/components/live/useApproach';
import { useLivePosition } from '@/components/live/useLivePosition';
import { useNotifications } from '@/components/notifications/NotificationProvider';
import { alertDistances } from '@/lib/alerts';
import { formatKm, placeShortName } from '@/lib/format';
import { toLngLat } from '@/lib/geo';
import { projectOnRoute } from '@/lib/route-progress';
import type { ListedTicket } from '@/lib/ticket-view';

/** Marks closer to an end than this would run into it. */
const MARK_MARGIN = 0.12;
/** The line on the narrowest phone, and about what a letter below it takes. */
const LINE_PX = 250;
const LETTER_PX = 6.5;

/** Stops on the way; a name that would run into its neighbour is left out, its mark is not. */
function placeMarks(stops: Array<{ id: string; name: string; along: number }>, lastName: string) {
  let end = -LETTER_PX;
  return stops
    .filter(({ along }) => along > MARK_MARGIN && along < 1 - MARK_MARGIN)
    .sort((a, b) => a.along - b.along)
    .map((stop) => {
      const half = (stop.name.length * LETTER_PX) / 2;
      const middle = stop.along * LINE_PX;
      const named =
        middle - half > end + LETTER_PX &&
        middle + half < LINE_PX - (lastName.length + 1) * LETTER_PX;
      if (named) end = middle + half;
      return { ...stop, named };
    });
}

/**
 * "Yolculuğun" card: the passenger's bus that is boarding or on the road right now, with the
 * distance left to their own stop.
 */
export function LiveJourneyCard({
  ticket,
  bootstrap,
}: {
  ticket: ListedTicket;
  bootstrap: TrackingBootstrap;
}) {
  const { prefs, notifyAny } = useNotifications();
  const { position, signal } = useLivePosition(bootstrap, { channel: false });
  const road = useTripRoad(bootstrap);
  const approach = useApproach(road, position);
  const { stops } = bootstrap.trip.route;
  const stopName = placeShortName(bootstrap.alighting.name);

  const share = (km: number) => (road.stopKm ? Math.min(1, Math.max(0, km / road.stopKm)) : 0);
  const done = share(approach?.travelledKm ?? 0);
  const marks = useMemo(
    () =>
      placeMarks(
        stops.map(({ id, location }) => {
          const point = toLngLat(location.coordinates);
          const on = point && projectOnRoute(road.route, road.metrics, point);
          const along = on && road.stopKm ? on.travelledKm / road.stopKm : 0;
          return { id, name: placeShortName(location.name), along };
        }),
        stopName,
      ),
    [road, stopName, stops],
  );
  const along = (value: number) => `calc((100% - 12px) * ${value})`;

  return (
    <Link
      href={`/trips/${bootstrap.trip.id}/live?ticketId=${ticket.id}`}
      className="flex flex-col gap-[14px] rounded-3xl border border-sk-line bg-white px-4 pb-[14px] pt-4 text-left text-inherit no-underline"
    >
      <span className="flex w-full items-center justify-between gap-2.5">
        <span className="chip flex-none gap-2 bg-sk-tint tracking-[0.08em] text-sk-brandInk">
          <span
            aria-hidden
            className={
              signal.level === 'live' ? 'live-dot h-2 w-2' : 'h-2 w-2 rounded-full bg-current'
            }
          />
          {position ? signal.label : ticket.status}
        </span>
        <span className="text-right text-[13px] text-sk-ink2">
          {ticket.day} {ticket.departure} · Koltuk {ticket.seatNo}
        </span>
      </span>
      <span className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[21px] font-extrabold">{ticket.route}</span>
        {approach ? (
          <span className="text-[15px] font-extrabold">{formatKm(approach.km)} km kaldı</span>
        ) : null}
      </span>

      <span aria-hidden className="relative block h-[30px] w-full">
        <span className="absolute left-1.5 right-1.5 top-[5px] h-[3px] rounded-sm bg-[#E6E6E1]" />
        <span
          className="absolute left-1.5 top-[5px] h-[3px] rounded-sm bg-sk-ink"
          style={{ width: along(done), transition: 'width 500ms linear' }}
        />
        <span className="absolute left-0 top-0 h-[13px] w-[13px] rounded-full bg-sk-ink" />
        {marks.map((mark) => (
          <span
            key={mark.id}
            className={`absolute top-0 box-border h-[13px] w-[13px] rounded-full ${
              mark.along <= done ? 'bg-sk-ink' : 'border-[3px] border-[#C9C9C3] bg-white'
            }`}
            style={{ left: along(mark.along) }}
          />
        ))}
        <span className="absolute right-0 top-0 box-border h-[13px] w-[13px] rounded-full border-[3px] border-sk-brand bg-white" />
        {approach ? (
          <span
            className="absolute -top-1 -ml-1 box-border h-[21px] w-[21px] rounded-full border-[3px] border-white bg-sk-brand"
            style={{
              left: along(done),
              boxShadow: '0 2px 8px rgba(200,35,27,.45)',
              transition: 'left 500ms linear',
            }}
          />
        ) : null}
        {marks.map((mark) =>
          mark.named ? (
            <span
              key={mark.id}
              className="absolute top-[17px] w-24 whitespace-nowrap text-center text-[11px] font-bold text-sk-ink3"
              style={{ left: `calc(${along(mark.along)} - 42px)` }}
            >
              {mark.name}
            </span>
          ) : null,
        )}
        <span className="absolute right-0 top-[17px] text-[11px] font-extrabold text-sk-brandInk">
          {stopName}
        </span>
      </span>

      <span className="flex w-full items-center justify-between gap-2.5 border-t border-sk-hair pt-3">
        <span className="inline-flex items-center gap-2 text-[13px] leading-snug text-sk-ink2">
          <Bell size={16} aria-hidden className="flex-none" />
          {notifyAny
            ? `İnişe ${alertDistances(prefs)} kala haber vereceğiz`
            : 'İniş bildirimleri kapalı'}
        </span>
        <span className="inline-flex flex-none items-center gap-1 text-sm font-extrabold text-sk-brandInk">
          Canlı izle
          <ChevronRight size={16} strokeWidth={2.6} aria-hidden />
        </span>
      </span>
    </Link>
  );
}

import Link from 'next/link';
import type { RouteOption } from '@ekspres/database';
import { daysBetween, dayOf } from '@/lib/days';
import {
  formatDuration,
  formatPrice,
  formatTime,
  minutesBetween,
  placeShortName,
} from '@/lib/format';
import type { FoundTrip } from '@/lib/search';

const SCARCE = 6;

/** One departure: times, stops on the way, seats left and price. It opens the seat map. */
export function TripCard({
  item: { trip, bus, availableSeats: seats },
  route,
  index,
}: {
  item: FoundTrip;
  route?: RouteOption;
  index: number;
}) {
  const laterDays = daysBetween(dayOf(trip.departureTime), dayOf(trip.arrivalTime));
  const layout = (bus.seatLayout as { layout?: string } | undefined)?.layout ?? '2+1';
  const via = (route?.via ?? []).map(placeShortName);
  const boarding = trip.status === 'boarding';

  return (
    <Link
      href={`/trips/${trip.id}/seats`}
      className="rise flex flex-col gap-[14px] rounded-3xl border border-sk-line bg-white px-4 pb-[14px] pt-4 text-inherit no-underline"
      style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
    >
      <span className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3">
        <span className="flex flex-col gap-0.5">
          <span className="num-md text-[26px] leading-none">{formatTime(trip.departureTime)}</span>
          <span className="text-xs text-sk-ink2">
            {route ? placeShortName(route.origin) : 'Kalkış'}
          </span>
        </span>
        <span className="flex min-w-0 flex-col items-center gap-1">
          <span className="text-xs font-bold text-sk-ink2">
            {formatDuration(minutesBetween(trip.departureTime, trip.arrivalTime))}
          </span>
          <span aria-hidden className="relative block h-2 w-full">
            <span className="absolute left-1 right-1 top-[3px] border-t-2 border-dashed border-[#CFCFC9]" />
            <span className="absolute left-0 top-0 h-2 w-2 rounded-full bg-sk-ink" />
            <span className="absolute right-0 top-0 box-border h-2 w-2 rounded-full border-2 border-sk-brand bg-white" />
          </span>
          <span className="max-w-full truncate text-[11px] text-sk-ink3">
            {!via.length ? 'Direkt' : via.length > 2 ? `${via.length} ara durak` : via.join(' · ')}
          </span>
        </span>
        <span className="flex flex-col items-end gap-0.5">
          <span className="num-md text-[26px] leading-none">{formatTime(trip.arrivalTime)}</span>
          <span className="text-xs text-sk-ink2">
            {route ? placeShortName(route.destination) : 'Varış'}
            {laterDays > 0 ? ` · +${laterDays} gün` : ''}
          </span>
        </span>
      </span>
      <span aria-hidden className="h-px w-full bg-sk-hair" />
      <span className="flex w-full items-center justify-between gap-2">
        <span className="flex flex-wrap gap-1.5">
          {boarding ? <span className="chip bg-sk-dark text-white">Biniş başladı</span> : null}
          <span className="chip bg-sk-bg font-bold text-[#3F434B]">
            {layout}
            {bus.totalSeats ? ` · ${bus.totalSeats} koltuk` : ''}
          </span>
          <span
            className={`chip ${
              !seats
                ? 'bg-[#E9E9E5] text-sk-ink2'
                : seats <= SCARCE
                  ? 'bg-sk-tint text-sk-brandInk'
                  : 'bg-sk-okBg text-sk-ok'
            }`}
          >
            {!seats ? 'Dolu' : seats <= SCARCE ? `Son ${seats} koltuk` : `${seats} boş koltuk`}
          </span>
        </span>
        <span className="flex-none text-[22px] font-extrabold">{formatPrice(trip.basePrice)}</span>
      </span>
      <span className="sr-only">Koltuk seç</span>
    </Link>
  );
}

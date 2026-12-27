import Link from 'next/link';
import { BusFront, CloudOff } from 'lucide-react';
import {
  seatService,
  SELLABLE_TRIP_STATUSES,
  ServerError,
  transportService,
} from '@ekspres/database';
import { BackButton } from '@/components/nav/BackButton';
import { Notice } from '@/components/Notice';
import { RetryButton } from '@/components/RetryButton';
import { SeatBooking, type SeatMapData } from '@/components/seats/SeatBooking';
import { dayOf } from '@/lib/days';
import { formatLongDate, formatTime, placeShortName } from '@/lib/format';
import { searchHref } from '@/lib/search';
import { getSessionUser } from '@/lib/session';

export const metadata = { title: 'Koltuk seçimi' };
export const dynamic = 'force-dynamic';

export default async function SeatSelectionPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, getSessionUser()]);
  const frame = (content: React.ReactNode) => (
    <div className="flex min-h-[100dvh] flex-col gap-4 px-4 pt-3.5">
      <BackButton fallback="/search" />
      {content}
    </div>
  );

  let seatMap: SeatMapData;
  let trip: Awaited<ReturnType<typeof transportService.getTripDetails>>;
  try {
    [seatMap, trip] = await Promise.all([
      seatService.getSeatMap(id, user?.id),
      transportService.getTripDetails(id),
    ]);
  } catch (error) {
    // A broken or unknown address, as opposed to a server that does not answer.
    if (error instanceof ServerError) {
      return frame(
        <Notice level="h1" icon={BusFront} title="Sefer bulunamadı" text="Bu sefer listede yok.">
          <Link href="/search" className="btn btn-brand h-12 text-base no-underline">
            Seferlere bak
          </Link>
        </Notice>,
      );
    }
    return frame(
      <Notice
        level="h1"
        alert
        icon={CloudOff}
        title="Koltuklar yüklenemedi"
        text="Bağlantıda bir sorun oldu. Biraz sonra tekrar dene."
      >
        <RetryButton />
      </Notice>,
    );
  }

  const { origin, destination } = trip.route;
  const route = `${placeShortName(origin.name)} → ${placeShortName(destination.name)}`;
  const departure = formatTime(trip.departureTime);
  const day = formatLongDate(trip.departureTime);

  const cancelled = trip.status === 'cancelled';
  const onSale =
    (SELLABLE_TRIP_STATUSES as readonly string[]).includes(trip.status) &&
    new Date(trip.departureTime) > new Date();
  if (!onSale) {
    return frame(
      <Notice
        level="h1"
        icon={BusFront}
        title={cancelled ? 'Bu sefer iptal edildi' : 'Bilet satışı kapandı'}
        text={`${route} · ${day} ${departure}. ${
          cancelled ? 'Aynı hatta başka bir sefer seçebilirsin.' : 'Bu seferin kalkış saati geçti.'
        }`}
      >
        <Link
          href={searchHref({
            originId: origin.id,
            destinationId: destination.id,
            date: dayOf(trip.departureTime),
          })}
          data-nav="replace"
          className="btn btn-brand h-12 text-base no-underline"
        >
          Başka sefer bul
        </Link>
      </Notice>,
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="flex items-center gap-3 px-4 pb-2 pt-3.5">
        <BackButton fallback="/search" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="m-0 text-lg font-extrabold">Koltuğunu seç</h1>
          <span className="truncate text-[13px] text-sk-ink2">
            {departure} · {route} · {day}
          </span>
        </div>
      </header>
      <SeatBooking
        tripId={id}
        initialData={seatMap}
        summary={{ departure, route, meta: day }}
        stopName={destination.name}
        passenger={{
          firstName: user?.firstName ?? '',
          lastName: user?.lastName ?? '',
          phone: '',
          email: user?.email ?? '',
        }}
      />
    </div>
  );
}

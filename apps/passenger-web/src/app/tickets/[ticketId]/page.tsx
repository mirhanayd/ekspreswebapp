import Link from 'next/link';
import { CircleCheck, CircleX, CloudOff, Ticket, X } from 'lucide-react';
import { ServerError, ticketPhase, ticketService } from '@ekspres/database';
import { BrandMark } from '@/components/BrandLogo';
import { BackButton } from '@/components/nav/BackButton';
import { Notice } from '@/components/Notice';
import { RetryButton } from '@/components/RetryButton';
import { SaveTickets } from '@/components/ticket/SaveTickets';
import { ShareTicketButton, TicketActions } from '@/components/ticket/TicketActions';
import { TicketQr } from '@/components/ticket/TicketQr';
import {
  formatDuration,
  formatLongDate,
  formatMinorPrice,
  formatTime,
  minutesBetween,
  placeShortName,
} from '@/lib/format';
import { qrSvgPath } from '@/lib/qr';
import { searchHref } from '@/lib/search';
import { requireSession } from '@/lib/session';
import { routeLabel, savedTicket, statusLabel } from '@/lib/ticket-view';

export const metadata = { title: 'Biletim' };
export const dynamic = 'force-dynamic';

const BOARDING_OPENS_MS = 20 * 60_000;

/** Two names share one line on every phone, so long ones step down a size. */
function codeClass(name: string) {
  return `num min-w-0 uppercase leading-none tracking-[-0.01em] ${
    placeShortName(name).length > 7
      ? 'text-[clamp(16px,5.2vw,20px)] [font-stretch:110%]'
      : 'text-[clamp(22px,6.9vw,27px)] [font-stretch:122%]'
  }`;
}

/**
 * Boarding pass: dark upper half, perforated divider, facts and the signed QR. Below it the
 * alighting-notification row and the live-tracking entry. A ticket that is over or cancelled keeps
 * its facts, but shows no code.
 */
export default async function TicketDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticketId: string }>;
  searchParams: Promise<{ yeni?: string }>;
}) {
  const [{ ticketId }, { yeni }] = await Promise.all([params, searchParams]);
  const user = await requireSession(`/tickets/${ticketId}`);

  let ticket: Awaited<ReturnType<typeof ticketService.getTicketDetail>>;
  try {
    ticket = await ticketService.getTicketDetail(ticketId, user.id);
  } catch (error) {
    // Not found, somebody else's or a broken address, as opposed to a server that does not answer.
    const missing = error instanceof ServerError;
    return (
      <div className="flex min-h-[100dvh] flex-col gap-4 px-4 pt-3.5">
        <BackButton fallback="/tickets" />
        <Notice
          level="h1"
          alert={!missing}
          icon={missing ? Ticket : CloudOff}
          title={missing ? 'Bilet bulunamadı' : 'Bilet yüklenemedi'}
          text={
            missing
              ? 'Bu hesapta böyle bir bilet yok.'
              : 'Biletin hesabında duruyor. Bağlantıda bir sorun oldu, biraz sonra tekrar dene.'
          }
        >
          {missing ? (
            <Link
              href="/tickets"
              data-nav="back"
              className="btn btn-brand h-12 text-base no-underline"
            >
              Biletlerime dön
            </Link>
          ) : (
            <RetryButton />
          )}
        </Notice>
      </div>
    );
  }

  const { trip, order } = ticket;
  const origin = trip.route.origin.name;
  const destination = trip.route.destination.name;
  const stopName = order.alightingLocation?.name ?? destination;
  const phase = ticketPhase(ticket);
  const usable = phase === 'upcoming' || phase === 'live';
  const status = statusLabel(phase, trip.status);
  const seatLayout = trip.bus.seatLayout as { layout?: string } | null;
  const fields = [
    { k: 'Yolcu', v: `${order.passengerFirstName} ${order.passengerLastName}` },
    { k: 'Koltuk', v: ticket.tripSeat.seatNo },
    { k: 'İniş', v: placeShortName(stopName) },
    { k: 'Otobüs', v: trip.bus.plateNumber, sub: seatLayout?.layout },
    {
      k: 'Biniş',
      v: formatTime(new Date(trip.departureTime.getTime() - BOARDING_OPENS_MS)),
      sub: 'kapı açılışı',
    },
    { k: 'Ücret', v: formatMinorPrice(order.totalMinor), sub: 'demo ödeme' },
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="flex h-[72px] items-center gap-3 px-4 pt-3.5">
        {yeni ? (
          <Link href="/" data-nav="replace" aria-label="Kapat" className="round-btn no-underline">
            <X size={20} strokeWidth={2.4} aria-hidden />
          </Link>
        ) : (
          <BackButton fallback="/tickets" />
        )}
        <h1 className="m-0 flex-1 text-lg font-extrabold">Biletim</h1>
        {usable ? (
          <ShareTicketButton
            title="Siirt Kurtalan Ekspres bileti"
            text={`${routeLabel(ticket)} · ${formatLongDate(trip.departureTime)} ${formatTime(trip.departureTime)} · Koltuk ${ticket.tripSeat.seatNo} · ${ticket.ticketNo}`}
          />
        ) : null}
      </header>

      <div className="flex flex-col gap-[14px] px-4 pb-7 pt-1">
        {phase === 'cancelled' ? (
          <div role="status" className="flex gap-3 rounded-[22px] bg-sk-tint p-4 text-sk-brandInk">
            <CircleX size={22} aria-hidden className="mt-px flex-none" />
            <span className="flex flex-col gap-1">
              <span className="text-base font-extrabold">
                {trip.status === 'cancelled' ? 'Sefer iptal edildi' : 'Bu bilet iptal edildi'}
              </span>
              <span className="text-sm leading-snug">
                Bu biletle biniş yapılamaz. Ücret iadesi uygulamadan yapılmıyor; bilet numaranla
                gişeye başvurabilirsin.
              </span>
            </span>
          </div>
        ) : null}

        <article
          className="ticket-in flex-none overflow-hidden rounded-[28px] bg-white"
          style={{ boxShadow: '0 26px 44px -26px rgba(22,23,27,.5)' }}
        >
          <div
            className={`flex flex-col gap-[18px] px-5 pb-5 pt-[18px] text-white ${
              usable ? 'bg-sk-dark' : 'bg-[#55585F]'
            }`}
          >
            <div className="flex items-center justify-between gap-2.5">
              <BrandMark tone="light" className="w-[96px]" />
              <span className="text-xs font-bold tracking-[0.08em] opacity-75">
                {ticket.ticketNo}
              </span>
            </div>
            <div className="flex flex-col gap-[5px]">
              <div className="flex justify-between gap-5 text-xs opacity-75">
                <span className="truncate">{origin}</span>
                <span className="truncate text-right">{destination}</span>
              </div>
              <div className="flex items-end justify-between gap-3">
                <span className={codeClass(origin)}>{placeShortName(origin)}</span>
                <span className={`${codeClass(destination)} text-right`}>
                  {placeShortName(destination)}
                </span>
              </div>
              <div className="flex items-end gap-3">
                <span className="num-md text-xl [font-stretch:115%]">
                  {formatTime(trip.departureTime)}
                </span>
                <span className="flex flex-1 flex-col items-center gap-1 pb-1.5">
                  <span className="text-[11px] leading-none opacity-75">
                    {formatDuration(minutesBetween(trip.departureTime, trip.arrivalTime))}
                  </span>
                  <span aria-hidden className="relative flex w-full justify-center">
                    <span className="absolute inset-x-0 top-1/2 -mt-px border-t-2 border-dashed border-white/25" />
                    <span
                      className={`relative flex h-[14px] w-5 flex-col justify-center gap-0.5 rounded px-[3px] ${
                        usable ? 'bg-sk-brand' : 'bg-[#8A8D94]'
                      }`}
                    >
                      <span className="h-0.5 rounded-sm bg-white/80" />
                      <span className="h-0.5 rounded-sm bg-white/80" />
                    </span>
                  </span>
                </span>
                <span className="num-md text-xl [font-stretch:115%]">
                  {formatTime(trip.arrivalTime)}
                </span>
              </div>
            </div>
            <div className="flex min-h-6 items-center justify-between gap-2.5 text-[13px]">
              <span className="opacity-75">{formatLongDate(trip.departureTime)}</span>
              {status ? (
                <span
                  className={`inline-flex h-6 flex-none items-center gap-1.5 rounded-xl px-[9px] text-xs font-extrabold ${
                    phase === 'live'
                      ? 'bg-[rgba(227,57,46,.18)] text-[#FF9A92]'
                      : 'bg-white/20 text-white'
                  }`}
                >
                  {phase === 'live' ? (
                    <span aria-hidden className="live-dot h-1.5 w-1.5 text-[#E3392E]" />
                  ) : null}
                  {status}
                </span>
              ) : null}
            </div>
          </div>

          <div aria-hidden className="relative h-[22px] bg-white">
            <span className="absolute -left-[11px] top-0 h-[22px] w-[22px] rounded-full bg-sk-bg" />
            <span className="absolute -right-[11px] top-0 h-[22px] w-[22px] rounded-full bg-sk-bg" />
            <span className="absolute inset-x-5 top-2.5 border-t-2 border-dashed border-[#E1E1DC]" />
          </div>

          <div className="flex flex-col gap-[18px] px-5 pb-5 pt-1">
            <dl className="m-0 grid grid-cols-2 gap-x-2.5 gap-y-4 min-[360px]:grid-cols-3">
              {fields.map((field) => (
                <div key={field.k} className="flex min-w-0 flex-col gap-[3px]">
                  <dt className="eyebrow">{field.k}</dt>
                  <dd className="m-0 break-words text-base font-extrabold leading-tight">
                    {field.v}
                  </dd>
                  {field.sub ? <dd className="m-0 text-xs text-sk-ink2">{field.sub}</dd> : null}
                </div>
              ))}
            </dl>
            {usable ? <BoardingCode ticketId={ticketId} userId={user.id} phase={phase} /> : null}
          </div>
        </article>

        {usable ? <SaveTickets add tickets={[savedTicket(ticket)]} /> : null}
        {usable ? (
          <TicketActions
            stopName={stopName}
            seatNo={ticket.tripSeat.seatNo}
            live={phase === 'live'}
            trackHref={`/trips/${trip.id}/live?ticketId=${ticket.id}`}
          />
        ) : (
          <>
            {phase === 'past' ? (
              <p className="m-0 flex items-center gap-2.5 px-1 text-sm text-sk-ink2">
                <CircleCheck size={18} aria-hidden className="flex-none" />
                {trip.status === 'completed'
                  ? 'Bu yolculuk tamamlandı. Yine bekleriz.'
                  : 'Bu seferin tarihi geçti.'}
              </p>
            ) : null}
            <Link
              href={searchHref({
                originId: trip.route.originId,
                destinationId: trip.route.destinationId,
              })}
              className="btn btn-brand h-[58px] flex-none no-underline"
            >
              Aynı hatta sefer bul
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

async function BoardingCode({
  ticketId,
  userId,
  phase,
}: {
  ticketId: string;
  userId: string;
  phase: 'upcoming' | 'live';
}) {
  const { payload } = await ticketService.getTicketQr(ticketId, userId);
  return <TicketQr ticketId={ticketId} phase={phase} initial={qrSvgPath(payload)} />;
}

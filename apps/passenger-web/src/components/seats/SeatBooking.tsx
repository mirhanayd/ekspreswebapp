'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import { useNav } from '@/components/nav/NavProvider';
import { formatMinorPrice } from '@/lib/format';
import { request, type RequestError } from '@/lib/request';
import { PaymentSheet, type Passenger } from './PaymentSheet';
import { SeatMap, placeSeats, type SeatLayoutItem, type SeatStatus } from './SeatMap';

type Seat = { id: string; seatNo: string; priceMinor: number; status: string };
type Hold = { holdId: string; seatNo: string; ttlSeconds: number };
export type SeatMapData = {
  seatLayout: { items: SeatLayoutItem[] };
  seats: Seat[];
  /** The seat this passenger is already holding on the trip. */
  hold: Hold | null;
};

/** Seats sell while the passenger looks at the plan, so it is read again this often. */
const REFRESH_MS = 20_000;

/** The deadline runs on this phone's own clock, which may show another time than the server's. */
type LiveHold = Hold & { until: number };
const withDeadline = (hold: Hold | null): LiveHold | null =>
  hold && { ...hold, until: Date.now() + hold.ttlSeconds * 1000 };

/**
 * Seat selection and payment for one trip: the plan, the selection bar and the payment sheet. The
 * server owns every hold, price and ticket. This component keeps up with it and makes sure that a
 * lost answer never costs the passenger their seat or a second payment.
 */
export function SeatBooking({
  tripId,
  initialData,
  summary,
  stopName,
  passenger,
}: {
  tripId: string;
  initialData: SeatMapData;
  summary: { departure: string; route: string; meta: string };
  stopName: string;
  passenger: Passenger;
}) {
  const nav = useNav();
  const router = useRouter();
  const [seats, setSeats] = useState(initialData.seats);
  const [hold, setHold] = useState(() => withDeadline(initialData.hold));
  const [pending, setPending] = useState<string | null>(null);
  const [popSeat, setPopSeat] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(initialData.hold?.ttlSeconds ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  /** A price that changed after the seat was held; it belongs to that hold only. */
  const [quote, setQuote] = useState<{ holdId: string; totalMinor: number } | null>(null);
  const order = useRef<{ holdId: string; id: string } | null>(null);
  /** From the tap on "öde" until it failed; after a success the ticket screen takes over. */
  const paying = useRef(false);
  /** Counts the passenger's own changes, so an older reading of the plan never undoes one. */
  const changes = useRef(0);
  const popTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(popTimer.current), []);

  const openTicket = useCallback(
    // The seat plan makes no sense behind a bought ticket, so the ticket takes its place.
    (ticketId: string) => nav.replace(`/tickets/${ticketId}?yeni=1`),
    [nav],
  );

  const signIn = useCallback(() => {
    nav.push(`/login?returnTo=${encodeURIComponent(`/trips/${tripId}/seats`)}`);
  }, [nav, tripId]);

  /** The ticket of an order whose payment answer never arrived, if there is one. */
  const findTicket = useCallback(async (holdId: string) => {
    if (order.current?.holdId !== holdId) return null;
    const { ticket } = await request<{ ticket: { id: string } | null }>(
      `checkout/order/${order.current.id}`,
    );
    return ticket?.id ?? null;
  }, []);

  /** The hold is gone: either it became a ticket without us hearing of it, or the time ran out. */
  const settle = useCallback(
    async (lost: LiveHold) => {
      const ticketId = await findTicket(lost.holdId).catch(() => null);
      if (ticketId) return openTicket(ticketId);
      setPayOpen(false);
      setError(`Koltuk ${lost.seatNo} için ayırma süresi doldu. Yeniden seçebilirsin.`);
    },
    [findTicket, openTicket],
  );

  const refresh = useCallback(async () => {
    const seen = changes.current;
    try {
      const data = await request<SeatMapData>(`seats/trip/${tripId}`);
      if (seen !== changes.current || paying.current) return;
      setSeats(data.seats);
      if (!hold) {
        setHold(withDeadline(data.hold));
      } else if (data.seats.find((seat) => seat.seatNo === hold.seatNo)?.status !== 'held') {
        setHold(null);
        await settle(hold);
      }
    } catch {
      // The plan on screen stays; the server checks the seat again when it is picked.
    }
  }, [hold, settle, tripId]);
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;

  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') void latestRefresh.current();
    };
    const timer = window.setInterval(look, REFRESH_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  useEffect(() => {
    if (!hold) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((hold.until - Date.now()) / 1000));
      setSecondsLeft(left);
      // A payment on its way decides for itself whether it was in time.
      if (left || paying.current) return;
      changes.current += 1;
      setHold(null);
      void settle(hold).then(() => latestRefresh.current());
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [hold, settle]);

  const mark = (seatNo: string, status: SeatStatus) =>
    setSeats((current) =>
      current.map((seat) => (seat.seatNo === seatNo ? { ...seat, status } : seat)),
    );

  async function pick(seatNo: string) {
    if (pending) return;
    changes.current += 1;
    setError(null);
    const previous = hold;
    const giveBack = async (old: LiveHold) => {
      mark(old.seatNo, 'available');
      // Best effort: a seat that is not given back returns to sale when its time is up.
      await request(`seats/hold/${old.holdId}`, 'DELETE').catch(() => undefined);
    };
    if (previous?.seatNo === seatNo) {
      setHold(null);
      await giveBack(previous);
      return;
    }

    setPending(seatNo);
    try {
      // The new seat first: if somebody was faster, the passenger still has the old one.
      const next = await request<Hold>('seats/hold', 'POST', { tripId, seatNo });
      setHold(withDeadline(next));
      mark(seatNo, 'held');
      setPopSeat(seatNo);
      window.clearTimeout(popTimer.current);
      popTimer.current = window.setTimeout(() => setPopSeat(null), 240);
      if (previous) await giveBack(previous);
    } catch (cause) {
      const { status, code, message } = cause as RequestError;
      if (status === 401) return signIn();
      setError(
        code === 'SEAT_TAKEN'
          ? `Koltuk ${seatNo} az önce başkası tarafından ayrıldı. Başka bir koltuk seç.`
          : message,
      );
      if (code === 'SEAT_TAKEN') mark(seatNo, 'held');
      // The server draws the page of a closed trip.
      if (code === 'TRIP_CLOSED') router.refresh();
    } finally {
      changes.current += 1;
      setPending(null);
    }
  }

  const selectedSeat = pending ?? hold?.seatNo ?? null;
  const seat = seats.find((item) => item.seatNo === selectedSeat);
  const free = seats.filter((item) => item.status === 'available');
  const priceMinor =
    quote && quote.holdId === hold?.holdId
      ? quote.totalMinor
      : (seat ?? free[0] ?? seats[0])?.priceMinor;

  async function pay(person: Passenger) {
    if (!hold) throw new Error('Önce bir koltuk seç.');
    paying.current = true;
    try {
      const bought = await findTicket(hold.holdId);
      if (bought) return bought;
      const { id } = await request<{ id: string }>('checkout/order', 'POST', {
        tripId,
        seatNo: hold.seatNo,
        holdId: hold.holdId,
        passengerFirstName: person.firstName,
        passengerLastName: person.lastName,
        passengerPhone: person.phone || undefined,
        passengerEmail: person.email || undefined,
        // A new key every time: a repeated one would bring back the details before the correction.
        idempotencyKey: crypto.randomUUID(),
        expectedTotalMinor: priceMinor,
      });
      order.current = { holdId: hold.holdId, id };
      const { ticket } = await request<{ ticket: { id: string } }>(
        `checkout/order/${id}/pay`,
        'POST',
      );
      return ticket.id;
    } catch (cause) {
      paying.current = false;
      const { status, code, details, message } = cause as RequestError;
      if (status === 401) signIn();
      if (code === 'TRIP_CLOSED') router.refresh();
      if (code === 'HOLD_ENDED') {
        // Given back in another tab, or too late: the plan shows it before the clock runs out.
        setHold(null);
        void settle(hold).then(() => latestRefresh.current());
      }
      if (code === 'PRICE_CHANGED' && typeof details?.totalMinor === 'number') {
        setQuote({ holdId: hold.holdId, totalMinor: details.totalMinor });
        throw new Error(`Bilet fiyatı ${formatMinorPrice(details.totalMinor)} oldu.`);
      }
      if (!status && order.current?.holdId === hold.holdId) {
        throw new Error('Bağlantı koptu. Tekrar dene; ödeme alındıysa ikinci kez alınmaz.');
      }
      throw new Error(message);
    }
  }

  const kind = placeSeats(initialData.seatLayout?.items ?? []).seats.find(
    (item) => item.seatNo === selectedSeat,
  )?.kind;
  const countdown = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const statusOf = (seatNo: string): SeatStatus =>
    (seats.find((item) => item.seatNo === seatNo)?.status ?? 'blocked') as SeatStatus;

  return (
    <>
      <div className="flex items-center gap-4 px-5 pb-2 pt-1 text-[13px] font-semibold text-[#3F434B]">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-3.5 w-4 rounded border-[1.5px] border-[#C9C9C3] bg-white"
          />
          Boş
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3.5 w-4 rounded bg-[#DCDCD6]" />
          Dolu
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3.5 w-4 rounded bg-sk-brand" />
          Seçimin
        </span>
        <span className="ml-auto text-sk-ink2">{free.length} boş</span>
      </div>

      <div className="px-0 pb-[150px] pt-1" aria-label="Otobüs yerleşim planı" role="group">
        <SeatMap
          items={initialData.seatLayout?.items ?? []}
          statusOf={statusOf}
          selectedSeat={selectedSeat}
          popSeat={popSeat}
          onPick={(seatNo) => void pick(seatNo)}
        />
      </div>

      <div
        className="fixed-col bottom-0 z-[5] box-border flex flex-col gap-2 border-t border-sk-line bg-white px-4 pt-3.5"
        style={{ paddingBottom: 'calc(22px + var(--safe-bottom))' }}
      >
        {error ? (
          <p
            role="alert"
            className="m-0 flex items-start gap-2 text-[13px] font-semibold text-sk-brandInk"
          >
            <TriangleAlert size={16} aria-hidden className="mt-px flex-none" />
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-[14px]">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[13px] leading-snug text-sk-ink2" aria-live="polite">
              {pending
                ? `Koltuk ${pending} ayrılıyor…`
                : selectedSeat
                  ? `Koltuk ${selectedSeat}${kind ? ` · ${kind}` : ''}`
                  : free.length
                    ? 'Haritadan bir koltuk seç'
                    : 'Bu seferde boş koltuk kalmadı'}
            </span>
            <span className="flex flex-wrap items-baseline gap-x-2">
              {priceMinor === undefined ? null : (
                <span className="text-2xl font-extrabold">{formatMinorPrice(priceMinor)}</span>
              )}
              {hold && !pending ? (
                <span className="whitespace-nowrap text-xs font-bold text-sk-ink2">
                  Ayırma süresi <span className="num-md">{countdown}</span>
                </span>
              ) : null}
            </span>
          </div>
          <button
            type="button"
            disabled={!hold || Boolean(pending)}
            onClick={() => {
              setError(null);
              setPayOpen(true);
            }}
            className="btn h-14 flex-none bg-sk-brand text-base text-white disabled:bg-[#B9BAB5]"
          >
            Devam et
            <ArrowRight size={18} strokeWidth={2.4} aria-hidden />
          </button>
        </div>
      </div>

      <PaymentSheet
        open={payOpen}
        onClose={() => setPayOpen(false)}
        summary={{ ...summary, meta: `${summary.meta} · Koltuk ${hold?.seatNo ?? '–'}` }}
        seatNo={hold?.seatNo ?? ''}
        countdown={countdown}
        priceLabel={priceMinor === undefined ? '' : formatMinorPrice(priceMinor)}
        stopName={stopName}
        initialPassenger={passenger}
        onPay={pay}
        onDone={openTicket}
      />
    </>
  );
}

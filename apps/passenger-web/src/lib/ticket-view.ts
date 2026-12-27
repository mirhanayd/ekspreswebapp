import type { TicketPhase } from '@ekspres/database';
import {
  formatDayShort,
  formatLongDate,
  formatNearDay,
  formatTime,
  placeShortName,
} from './format';
import type { SavedTicket } from './saved-tickets';

/** What the wallet and the home screen read from a ticket. */
export type WalletTicket = {
  id: string;
  tripSeat: { seatNo: string };
  trip: {
    id: string;
    status: string;
    departureTime: Date;
    bus: { plateNumber: string };
    route: { origin: { name: string }; destination: { name: string } };
  };
};

export type ListedTicket = {
  id: string;
  phase: TicketPhase;
  /** "Bugün", "Yarın" or "2 Oca". */
  day: string;
  /** "2 Oca", also for today; the past list always names the date. */
  date: string;
  departure: string;
  route: string;
  seatNo: string;
  plate: string;
  /** How the trip is going or went; null while it is still ahead. */
  status: string | null;
};

/** The facts a passenger needs at the bus door when the phone has no connection. */
export function savedTicket(
  ticket: WalletTicket & {
    ticketNo: string;
    order: { passengerFirstName: string; passengerLastName: string };
  },
): SavedTicket {
  const { id, ticketNo, trip, order, tripSeat } = ticket;
  return {
    id,
    ticketNo,
    passenger: `${order.passengerFirstName} ${order.passengerLastName}`,
    route: routeLabel(ticket),
    date: formatLongDate(trip.departureTime),
    departure: formatTime(trip.departureTime),
    departsAt: trip.departureTime.toISOString(),
    seatNo: tripSeat.seatNo,
    plate: trip.bus.plateNumber,
  };
}

export type Wallet<T> = { active: T[]; past: T[]; cancelled: T[] };

export const routeLabel = ({ trip: { route } }: Pick<WalletTicket, 'trip'>) =>
  `${placeShortName(route.origin.name)} → ${placeShortName(route.destination.name)}`;

export function statusLabel(phase: TicketPhase, tripStatus: string) {
  if (phase === 'cancelled') return 'İptal edildi';
  if (phase === 'live') return tripStatus === 'boarding' ? 'Biniş başladı' : 'Yolda';
  if (phase === 'past') return tripStatus === 'completed' ? 'Tamamlandı' : 'Tarihi geçti';
  return null;
}

export function listedTicket(ticket: WalletTicket, phase: TicketPhase): ListedTicket {
  const { trip } = ticket;
  return {
    id: ticket.id,
    phase,
    day: formatNearDay(trip.departureTime, { short: true }),
    date: formatDayShort(trip.departureTime),
    departure: formatTime(trip.departureTime),
    route: routeLabel(ticket),
    seatNo: ticket.tripSeat.seatNo,
    plate: trip.bus.plateNumber,
    status: statusLabel(phase, trip.status),
  };
}

/**
 * The two lists of the wallet. A cancelled trip stays among the coming ones until its departure
 * time, because a ticket that quietly moved to the past would be missed.
 */
export function splitWallet<T extends WalletTicket>(wallet: Wallet<T>, now = Date.now()) {
  const departure = (ticket: T) => ticket.trip.departureTime.getTime();
  const ahead = (ticket: T) => departure(ticket) > now;
  return {
    coming: [...wallet.active, ...wallet.cancelled.filter(ahead)].sort(
      (a, b) => departure(a) - departure(b),
    ),
    over: [...wallet.past, ...wallet.cancelled.filter((ticket) => !ahead(ticket))].sort(
      (a, b) => departure(b) - departure(a),
    ),
  };
}

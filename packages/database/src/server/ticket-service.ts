import { and, eq } from 'drizzle-orm';
import * as schema from '../schema/index.js';
import { signJwtPayload } from './auth.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { requireUuid as uuid } from './validation.js';

const QR_TTL_SECONDS = 300;
type Database = ReturnType<typeof serverDatabase>;

function safeTicket<T extends { qrTokenHash?: string | null }>(ticket: T) {
  const { qrTokenHash: _qrTokenHash, ...safe } = ticket;
  void _qrTokenHash;
  return safe;
}

export type TicketPhase = 'upcoming' | 'live' | 'past' | 'cancelled';

/**
 * Where a ticket stands for its passenger. A bus that leaves late keeps its tickets usable: until
 * the planned arrival, a trip that nobody has started yet is late and not over.
 */
export function ticketPhase(
  ticket: { status: string; trip: { status: string; arrivalTime: Date } },
  now = new Date(),
): TicketPhase {
  const { status, arrivalTime } = ticket.trip;
  if (ticket.status === 'cancelled' || status === 'cancelled') return 'cancelled';
  if (status === 'boarding' || status === 'in_transit') return 'live';
  return status === 'completed' || arrivalTime <= now ? 'past' : 'upcoming';
}

export function createTicketQrPayload(ticket: { id: string; ticketNo: string; tripId: string }) {
  const expiresAt = new Date(Date.now() + QR_TTL_SECONDS * 1000);
  return {
    payload: signJwtPayload(
      {
        purpose: 'ticket-qr',
        sub: ticket.id,
        ticketNo: ticket.ticketNo,
        tripId: ticket.tripId,
      },
      QR_TTL_SECONDS,
    ),
    expiresAt: expiresAt.toISOString(),
  };
}

const ticketRelations = {
  trip: { with: { route: { with: { origin: true, destination: true } }, bus: true } },
  tripSeat: true,
  order: { with: { alightingLocation: true } },
} as const;

export function createTicketService(database: () => Database = serverDatabase) {
  return {
    /** The passenger's wallet: the next departure first, trips that are over latest first. */
    async getMyTickets(userId: string) {
      uuid(userId, 'userId');
      const tickets = await database().query.tickets.findMany({
        where: eq(schema.tickets.userId, userId),
        with: ticketRelations,
      });
      type Ticket = Omit<(typeof tickets)[number], 'qrTokenHash'>;
      const groups: Record<'active' | 'past' | 'cancelled', Ticket[]> = {
        active: [],
        past: [],
        cancelled: [],
      };
      const now = new Date();
      const departure = (ticket: Ticket) => ticket.trip.departureTime.getTime();
      for (const ticket of tickets.map(safeTicket).sort((a, b) => departure(b) - departure(a))) {
        const phase = ticketPhase(ticket, now);
        if (phase === 'past' || phase === 'cancelled') groups[phase].push(ticket);
        else groups.active.unshift(ticket);
      }
      return groups;
    },

    async getTicketDetail(ticketId: string, userId: string) {
      uuid(ticketId, 'ticketId');
      uuid(userId, 'userId');
      const ticket = await database().query.tickets.findFirst({
        where: eq(schema.tickets.id, ticketId),
        with: ticketRelations,
      });
      if (!ticket) throw new ServerError(404, 'Bilet bulunamadı.');
      if (ticket.userId !== userId) throw new ServerError(403, 'Bu bilete erişim yetkiniz yok.');
      return safeTicket(ticket);
    },

    /** A fresh code and where the ticket stands, so an open ticket notices that its trip moved on. */
    async getTicketQr(ticketId: string, userId: string) {
      uuid(ticketId, 'ticketId');
      uuid(userId, 'userId');
      const ticket = await database().query.tickets.findFirst({
        where: and(eq(schema.tickets.id, ticketId), eq(schema.tickets.userId, userId)),
        with: { trip: { columns: { status: true, arrivalTime: true } } },
      });
      if (!ticket) throw new ServerError(404, 'Bilet bulunamadı.');
      if (ticket.status !== 'active') throw new ServerError(409, 'Bilet aktif değil.');
      return { ...createTicketQrPayload(ticket), phase: ticketPhase(ticket) };
    },
  };
}

export const ticketService = createTicketService();

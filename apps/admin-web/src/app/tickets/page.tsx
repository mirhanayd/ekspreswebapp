import Link from 'next/link';
import { ArrowRight, Search } from 'lucide-react';
import {
  Badge,
  Card,
  EmptyRow,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import type { AdminTicket } from '@/lib/admin-types';
import { adminApiJson } from '@/lib/server-api';
import { formatDayTime, formatMoney, ticketMeta, ticketStatusMeta } from '@/lib/trip-status';

export const metadata = { title: 'Biletler' };

/** The most the server returns at once (see admin-service `getTickets`). */
const TICKET_LIMIT = 100;

type TicketSearch = { query?: string; status?: string; tripId?: string };

export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<TicketSearch>;
}) {
  const { query = '', status = '', tripId = '' } = await searchParams;
  const search = new URLSearchParams({ query, status, tripId });
  const tickets = await adminApiJson<AdminTicket[]>(`/admin/tickets?${search}`);
  const filtered = Boolean(query || status || tripId);
  const valid = tickets.filter((ticket) => ticket.status !== 'cancelled');
  const total = valid.reduce((sum, ticket) => sum + ticket.amountMinor, 0);
  const trip = tripId ? tickets[0] : undefined;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Biletler"
        title="Operasyonel bilet listesi"
        description={
          trip
            ? `${trip.originName} → ${trip.destinationName} · ${formatDayTime(trip.departureTime)} · ${trip.plateNumber}`
            : 'Yolcu adı, e-posta, bilet no, sipariş no veya plakayla arayın.'
        }
      />

      <Card>
        <form
          action="/tickets"
          className="flex flex-col gap-2 border-b border-adm-line p-3 sm:flex-row"
        >
          {tripId ? <input type="hidden" name="tripId" value={tripId} /> : null}
          <label className="relative flex-1">
            <span className="sr-only">Bilet ara</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted"
              aria-hidden
            />
            <input
              key={query}
              type="search"
              name="query"
              defaultValue={query}
              maxLength={100}
              className="ops-field pl-9"
              placeholder="Yolcu, e-posta, bilet no, sipariş no veya plaka"
            />
          </label>
          <label>
            <span className="sr-only">Bilet durumu</span>
            <select key={status} name="status" defaultValue={status} className="ops-field sm:w-44">
              <option value="">Tüm durumlar</option>
              {Object.entries(ticketStatusMeta).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="ops-btn ops-btn-primary">
            Ara
          </button>
          {filtered ? (
            <Link href="/tickets" className="ops-btn ops-btn-secondary">
              Temizle
            </Link>
          ) : null}
        </form>

        <p className="border-b border-adm-line px-4 py-2.5 text-sm text-adm-muted">
          {tickets.length === TICKET_LIMIT
            ? `En yeni ${TICKET_LIMIT} bilet`
            : `${tickets.length} bilet`}
          {tickets.length ? ` · iptaller hariç ${formatMoney(total)}` : ''}
        </p>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Bilet</TableHead>
              <TableHead className="hidden xl:table-cell">Yolcu</TableHead>
              <TableHead className="hidden lg:table-cell">Sefer</TableHead>
              <TableHead className="hidden lg:table-cell">Koltuk</TableHead>
              <TableHead>Tutar</TableHead>
              <TableHead className="hidden lg:table-cell">Durum</TableHead>
              <TableHead>
                <span className="sr-only">Ayrıntı</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tickets.map((ticket) => {
              const meta = ticketMeta(ticket.status);
              const status = <Badge tone={meta.tone}>{meta.label}</Badge>;
              const passenger = (
                <>
                  <p className="font-medium">{ticket.passenger}</p>
                  <p className="break-all text-xs text-adm-muted">{ticket.passengerEmail}</p>
                </>
              );
              const journey = `${ticket.originName} → ${ticket.destinationName}`;
              const departure = `${formatDayTime(ticket.departureTime)} · ${ticket.plateNumber}`;
              return (
                <TableRow key={ticket.id}>
                  <TableCell>
                    <p className="whitespace-nowrap font-medium">{ticket.ticketNo}</p>
                    <p className="text-xs text-adm-muted">{formatDayTime(ticket.issuedAt)}</p>
                    <div className="mt-2 xl:hidden">{passenger}</div>
                    <div className="mt-1 text-xs text-adm-muted lg:hidden">
                      <p>{journey}</p>
                      <p>
                        {departure} · Koltuk {ticket.seatNo}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="hidden xl:table-cell">{passenger}</TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <p className="min-w-40">{journey}</p>
                    <p className="whitespace-nowrap text-xs text-adm-muted">{departure}</p>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">{ticket.seatNo}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span
                      className={
                        ticket.status === 'cancelled'
                          ? 'text-adm-muted line-through'
                          : 'font-medium'
                      }
                    >
                      {formatMoney(ticket.amountMinor)}
                    </span>
                    <p className="mt-1 lg:hidden">{status}</p>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">{status}</TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={`/tickets/${ticket.id}`}
                      className="ops-link inline-flex min-h-9 items-center gap-1"
                      aria-label={`${ticket.ticketNo} biletini aç`}
                    >
                      Aç
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })}
            {!tickets.length ? (
              <EmptyRow colSpan={7}>
                {filtered ? 'Bu aramaya uyan bilet yok.' : 'Henüz bilet satılmadı.'}
              </EmptyRow>
            ) : null}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

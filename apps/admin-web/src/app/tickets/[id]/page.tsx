import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { ServerError } from '@ekspres/database';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import type { AdminTicket } from '@/lib/admin-types';
import { adminApiJson } from '@/lib/server-api';
import {
  formatDateTime,
  formatMoney,
  isRunningTrip,
  statusMeta,
  ticketMeta,
  tripCode,
} from '@/lib/trip-status';

export const metadata = { title: 'Bilet ayrıntısı' };

async function readTicket(id: string) {
  try {
    return await adminApiJson<AdminTicket>(`/admin/tickets/${encodeURIComponent(id)}`);
  } catch (error) {
    // A mistyped address and a ticket that does not exist are the same to an operator.
    if (error instanceof ServerError && (error.status === 400 || error.status === 404)) notFound();
    throw error;
  }
}

export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ticket = await readTicket((await params).id);
  const status = ticketMeta(ticket.status);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link
        href="/tickets"
        className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-adm-muted hover:text-adm-text"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Bilet listesi
      </Link>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="page-eyebrow">Bilet</p>
              <CardTitle className="mt-1 text-2xl">{ticket.ticketNo}</CardTitle>
              <p className="mt-1 text-sm text-adm-muted">
                {formatDateTime(ticket.issuedAt)} tarihinde kesildi
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Badge tone={status.tone}>{status.label}</Badge>
              <span
                className={`text-xl font-semibold ${ticket.status === 'cancelled' ? 'text-adm-muted line-through' : ''}`}
              >
                {formatMoney(ticket.amountMinor)}
              </span>
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FieldGroup
            title="Yolcu"
            fields={[
              ['Ad soyad', ticket.passenger],
              ['Hesap e-postası', ticket.passengerEmail],
              ['Koltuk', ticket.seatNo],
              ['Sipariş no', ticket.orderNo],
            ]}
          />
          <FieldGroup
            title="Sefer"
            fields={[
              ['Güzergâh', `${ticket.originName} → ${ticket.destinationName}`],
              ['Kalkış', formatDateTime(ticket.departureTime)],
              ['Otobüs', ticket.plateNumber],
              ['Sefer durumu', statusMeta(ticket.tripStatus).label],
            ]}
          />
        </CardContent>
        <div className="flex flex-wrap gap-2 border-t border-adm-line px-4 py-4 sm:px-5">
          <Link
            href={`/operations/trips?trip=${ticket.tripId}`}
            className="ops-btn ops-btn-primary"
          >
            Sefer {tripCode(ticket.tripId)}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link href={`/tickets?tripId=${ticket.tripId}`} className="ops-btn ops-btn-secondary">
            Seferin biletleri
          </Link>
          {isRunningTrip(ticket.tripStatus) ? (
            <Link
              href={`/operations/fleet?trip=${ticket.tripId}`}
              className="ops-btn ops-btn-secondary"
            >
              Haritada aç
            </Link>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

function FieldGroup({ title, fields }: { title: string; fields: Array<[string, ReactNode]> }) {
  return (
    <div className="min-w-0">
      <h2 className="metric-label">{title}</h2>
      <dl className="mt-2 divide-y divide-adm-line rounded-btn border border-adm-line">
        {fields.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 px-3 py-2.5">
            <dt className="shrink-0 text-xs text-adm-muted">{label}</dt>
            <dd className="min-w-0 break-words text-right text-sm font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

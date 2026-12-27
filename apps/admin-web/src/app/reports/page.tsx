import type { ReactNode } from 'react';
import { Banknote, Percent, Ticket } from 'lucide-react';
import { reportDay, SalesChart } from '@/components/SalesChart';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import type { AdminReports } from '@/lib/admin-types';
import { adminApiJson } from '@/lib/server-api';
import {
  formatDateTime,
  formatMoney,
  statusMeta,
  ticketMeta,
  ticketStatusMeta,
  tripStatusOrder,
} from '@/lib/trip-status';

export const metadata = { title: 'Raporlar' };

const inOrder = (order: readonly string[], items: AdminReports['tripStatuses']) =>
  [...items].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

export default async function ReportsPage() {
  const report = await adminApiJson<AdminReports>('/admin/reports');
  const days = report.dailySales.length;
  const revenue = report.dailySales.reduce((sum, day) => sum + day.revenueMinor, 0);
  const tickets = report.dailySales.reduce((sum, day) => sum + day.tickets, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Raporlar"
        title="Satış ve doluluk"
        description="İptal edilen seferlerin biletleri satışa ve gelire sayılmaz."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <MetricTile
          icon={<Banknote aria-hidden />}
          label={`${days} günlük gelir`}
          value={formatMoney(revenue)}
          hint={
            tickets ? `Bilet başına ${formatMoney(Math.round(revenue / tickets))}` : 'Satış yok'
          }
        />
        <MetricTile
          icon={<Ticket aria-hidden />}
          label={`${days} günlük bilet`}
          value={tickets.toString()}
          hint={`Günde ortalama ${(tickets / days).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`}
        />
        <MetricTile
          icon={<Percent aria-hidden />}
          label="Doluluk, tüm seferler"
          value={`%${report.occupancy.percent}`}
          hint={`${report.occupancy.sold}/${report.occupancy.seats} koltuk satıldı`}
          meter={report.occupancy.percent}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Son {days} gün satış</CardTitle>
          <CardDescription>Ödemesi alınan biletlerin günlük geliri</CardDescription>
        </CardHeader>
        <CardContent>
          <SalesChart sales={report.dailySales} tableElsewhere />
        </CardContent>
        <div className="border-t border-adm-line">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Gün</TableHead>
                <TableHead className="text-right">Bilet</TableHead>
                <TableHead className="text-right">Gelir</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.dailySales.map((day) => (
                <TableRow key={day.date}>
                  <TableCell className="whitespace-nowrap">{reportDay(day.date)}</TableCell>
                  <TableCell className="text-right">{day.tickets}</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium">
                    {formatMoney(day.revenueMinor)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <DistributionCard
          title="Sefer durumları"
          description="Bugüne kadar açılan bütün seferler"
          items={inOrder(tripStatusOrder, report.tripStatuses)}
          label={(status) => statusMeta(status).label}
        />
        <DistributionCard
          title="Bilet durumları"
          description="Bugüne kadar kesilen bütün biletler"
          items={inOrder(Object.keys(ticketStatusMeta), report.ticketStatuses)}
          label={(status) => ticketMeta(status).label}
        />
      </div>

      <p className="text-xs text-adm-muted">
        {formatDateTime(report.generatedAt)} itibarıyla. Günler Türkiye saatine göredir.
      </p>
    </div>
  );
}

function MetricTile({
  icon,
  label,
  value,
  hint,
  meter,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  meter?: number;
}) {
  return (
    <section className="surface p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="metric-label">{label}</h2>
        <span className="shrink-0 text-adm-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      </div>
      <p className="metric-value mt-2">{value}</p>
      {typeof meter === 'number' ? (
        <span className="ops-meter mt-3" aria-hidden>
          <span className="ops-meter-fill" style={{ width: `${Math.min(100, meter)}%` }} />
        </span>
      ) : null}
      <p className="mt-2 text-sm text-adm-muted">{hint}</p>
    </section>
  );
}

function DistributionCard({
  title,
  description,
  items,
  label,
}: {
  title: string;
  description: string;
  items: Array<{ status: string; value: number }>;
  // eslint-disable-next-line no-unused-vars
  label: (status: string) => string;
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.map((item) => {
          const percent = Math.round((item.value / total) * 100);
          return (
            <div key={item.status}>
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">{label(item.status)}</span>
                <span className="font-medium">
                  {item.value}
                  <span className="ml-1.5 text-xs text-adm-muted">%{percent}</span>
                </span>
              </div>
              <span className="ops-meter mt-1.5" aria-hidden>
                <span className="ops-meter-fill" style={{ width: `${percent}%` }} />
              </span>
            </div>
          );
        })}
        {!items.length ? (
          <p className="py-6 text-center text-sm text-adm-muted">Henüz kayıt yok.</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

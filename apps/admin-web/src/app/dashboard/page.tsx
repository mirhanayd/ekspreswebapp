import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  BusFront,
  Clock,
  Flag,
  Gauge,
  type LucideIcon,
  ReceiptText,
  WifiOff,
  Ticket,
  UserX,
  Users,
} from 'lucide-react';
import { AutoRefresh } from '@/components/AutoRefresh';
import { SalesChart } from '@/components/SalesChart';
import { TRIP_COLUMNS, TripCells, TripHeadings } from '@/components/TripCells';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyRow,
  PageHeader,
  StatusChip,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@/components/ui';
import type {
  AdminOverview,
  AdminReports,
  AdminTransport,
  DriverRecord,
  FleetTrip,
} from '@/lib/admin-types';
import { adminApiJson, adminApiJsonOptional } from '@/lib/server-api';
import { type Attention, attentionList, isLateToStart } from '@/lib/trip-board';
import {
  formatClock,
  formatDateTime,
  formatDay,
  formatDayTime,
  formatDuration,
  formatLongDay,
  formatMoney,
  isOpenTrip,
  isRunningTrip,
  isSameOperationsDay,
  statusMeta,
  tripStatusBar,
  tripStatusOrder,
} from '@/lib/trip-status';

export const metadata = { title: 'Genel bakış' };

const ATTENTION_ROWS = 6;

export default async function DashboardPage() {
  const metrics = await adminApiJson<AdminOverview>('/admin/overview');
  const [fleet, reports, transport, drivers] = await Promise.all([
    adminApiJsonOptional<FleetTrip[]>('/admin/fleet', []),
    adminApiJsonOptional<AdminReports | null>('/admin/reports', null),
    adminApiJsonOptional<AdminTransport | null>('/admin/transport', null),
    adminApiJsonOptional<DriverRecord[]>('/admin/drivers', []),
  ]);

  const now = new Date();
  const trips = transport?.trips ?? [];
  const driverById = new Map(drivers.map((driver) => [driver.id, driver]));
  const tripById = new Map(trips.map((trip) => [trip.id, trip]));

  const todayTrips = trips.filter((trip) => isSameOperationsDay(trip.departureTime, now));
  const statusCounts = tripStatusOrder
    .map((status) => ({ status, value: todayTrips.filter((t) => t.status === status).length }))
    .filter((item) => item.value > 0);

  const todaySeats = todayTrips.reduce((sum, trip) => sum + trip.totalSeats, 0);
  const todaySold = todayTrips.reduce((sum, trip) => sum + trip.soldSeats, 0);
  const occupancy = todaySeats
    ? Math.round((todaySold / todaySeats) * 100)
    : (reports?.occupancy.percent ?? 0);

  const sales = reports?.dailySales ?? [];
  const todayRevenue = sales[0]?.revenueMinor ?? 0;

  const upcoming = trips
    .filter((trip) => isOpenTrip(trip.status) && new Date(trip.arrivalTime) >= now)
    .sort((a, b) => a.departureTime.localeCompare(b.departureTime))
    .slice(0, 6);
  const attention = attentionList(trips, fleet, drivers, now);
  const moving = fleet.filter((trip) => isRunningTrip(trip.status));

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={60} />
      <PageHeader
        eyebrow="Genel bakış"
        title="Operasyon özeti"
        description={formatLongDay(metrics.generatedAt)}
        actions={
          <span
            className={`chip-status h-8 px-3 ${metrics.liveVehicles ? 'chip-live' : 'chip-neutral'}`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden />
            {metrics.liveVehicles} canlı araç
          </span>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi icon={BusFront} label="Bugünkü seferler" value={todayTrips.length.toString()}>
          <StatusDistribution items={statusCounts} />
        </Kpi>
        <Kpi icon={Ticket} label="Satılan bilet" value={metrics.ticketsToday.toString()}>
          <p className="text-sm text-adm-muted">Bugün · toplam {metrics.paidOrders} satış</p>
        </Kpi>
        <Kpi icon={Users} label="Doluluk" value={`%${occupancy}`}>
          <span className="ops-meter" aria-hidden>
            <span className="ops-meter-fill" style={{ width: `${Math.min(100, occupancy)}%` }} />
          </span>
          <p className="mt-2 text-sm text-adm-muted">
            {todaySeats
              ? `Bugün ${todaySold}/${todaySeats} koltuk`
              : 'Bugün sefer yok; tüm seferler'}
          </p>
        </Kpi>
        <Kpi icon={ReceiptText} label="Bilet geliri" value={formatMoney(todayRevenue)}>
          <p className="text-sm text-adm-muted">
            Bugün · toplam {formatMoney(metrics.revenueMinor)}
          </p>
        </Kpi>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Son 14 gün satış</CardTitle>
                <CardDescription>Günlük başarılı ödeme geliri</CardDescription>
              </div>
              <Link href="/reports" className="ops-btn ops-btn-secondary">
                Raporlar
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {reports ? (
              <SalesChart sales={sales} />
            ) : (
              <p className="py-16 text-center text-sm text-adm-muted">
                Satış verisi şu anda alınamadı.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="scroll-mt-24" id="dikkat">
          <CardHeader>
            <CardTitle>Dikkat gerektirenler</CardTitle>
            <CardDescription>Geciken, şoförsüz ve sinyali kesilen seferler</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {attention.slice(0, ATTENTION_ROWS).map((item) => (
              <AttentionRow key={`${item.kind}:${item.tripId}`} item={item} />
            ))}
            {attention.length > ATTENTION_ROWS ? (
              <Link href="/operations/trips" className="ops-link inline-block text-sm">
                {attention.length - ATTENTION_ROWS} kayıt daha
              </Link>
            ) : null}
            {!attention.length ? (
              <p className="py-8 text-center text-sm text-adm-muted">
                {transport
                  ? 'Şu an dikkat gerektiren bir durum yok.'
                  : 'Sefer verisi şu anda alınamadı.'}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Şu an yolda</CardTitle>
              <CardDescription>Yolcu alımı ve yolculuk aşamasındaki araçlar</CardDescription>
            </div>
            <Link href="/operations/fleet" className="ops-btn ops-btn-secondary">
              Canlı filo
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {moving.length ? (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {moving.map((trip) => {
                const detail = tripById.get(trip.tripId);
                const driver = detail?.driverId ? driverById.get(detail.driverId) : undefined;
                return (
                  <li key={trip.tripId} className="min-w-0">
                    <Link
                      href={`/operations/fleet?trip=${trip.tripId}`}
                      className="block rounded-card border border-adm-line p-4 transition hover:border-ink-300"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="plate">{trip.plateNumber}</span>
                        <StatusChip status={trip.status} />
                      </div>
                      <p className="mt-3 truncate text-sm font-medium">
                        {trip.originName} → {trip.destinationName}
                      </p>
                      <p className="mt-0.5 truncate text-sm text-adm-muted">
                        {driver ? `${driver.firstName} ${driver.lastName}` : 'Şoför atanmadı'}
                      </p>
                      <div className="mt-3 flex items-center justify-between text-sm text-adm-muted">
                        <span className="flex items-center gap-1.5">
                          <Gauge className="h-4 w-4" aria-hidden />
                          {trip.latest ? `${Math.round(trip.latest.speedKph)} km/sa` : '—'}
                        </span>
                        <span>Varış {formatClock(trip.arrivalTime)}</span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-adm-muted">
              Şu anda yolda olan sefer bulunmuyor.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Yaklaşan seferler</CardTitle>
              <CardDescription>Kalkışı yaklaşan planlı seferler</CardDescription>
            </div>
            <Link href="/operations/trips" className="ops-btn ops-btn-secondary">
              Tüm seferler
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </CardHeader>
        <CardContent className="p-0 sm:p-0">
          <Table>
            <TableHeader>
              <TripHeadings first="Kalkış" />
            </TableHeader>
            <TableBody>
              {upcoming.map((trip) => (
                <TableRow key={trip.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`/operations/trips?trip=${trip.id}`}
                      className="group relative block min-h-11"
                    >
                      <span className="block font-medium group-hover:underline">
                        {formatClock(trip.departureTime)}
                      </span>
                      <span className="block text-xs text-adm-muted">
                        {formatDay(trip.departureTime)}
                      </span>
                      <span className="sr-only">
                        {trip.originName} → {trip.destinationName} seferini aç
                      </span>
                    </Link>
                  </TableCell>
                  <TripCells
                    trip={trip}
                    driver={driverById.get(trip.driverId ?? '')}
                    late={isLateToStart(trip, now)}
                  />
                </TableRow>
              ))}
              {!upcoming.length ? (
                <EmptyRow colSpan={TRIP_COLUMNS}>Yaklaşan sefer yok.</EmptyRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-xs text-adm-muted">
        Son güncelleme {formatDateTime(metrics.generatedAt)} · sayfa her dakika yenilenir
      </p>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: typeof BusFront;
  label: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <section className="surface p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="metric-label">{label}</h2>
        <Icon className="h-4 w-4 shrink-0 text-adm-muted" aria-hidden />
      </div>
      <p className="metric-value mt-2">{value}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function StatusDistribution({ items }: { items: Array<{ status: string; value: number }> }) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <p className="text-sm text-adm-muted">Bugün planlı sefer yok</p>;
  return (
    <div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {items.map((item) => (
          <span
            key={item.status}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${(item.value / total) * 100}%`,
              backgroundColor: tripStatusBar[item.status as keyof typeof tripStatusBar],
            }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-adm-muted">
        {items.map((item) => (
          <li key={item.status} className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: tripStatusBar[item.status as keyof typeof tripStatusBar] }}
              aria-hidden
            />
            {statusMeta(item.status).label}{' '}
            <span className="font-medium text-adm-text">{item.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ATTENTION: Record<
  Attention['kind'],
  {
    icon: LucideIcon;
    action: string;
    // eslint-disable-next-line no-unused-vars
    detail: (minutes: number | null) => string;
  }
> = {
  late: {
    icon: Clock,
    action: 'Sefere git',
    detail: (minutes) => `kalkış ${formatDuration(minutes ?? 0)} geçti, sefer başlatılmadı`,
  },
  silent: {
    icon: WifiOff,
    action: 'Haritada aç',
    detail: (minutes) =>
      minutes === null ? 'yolda, hiç konum alınmadı' : `${formatDuration(minutes)} konum gelmiyor`,
  },
  unfinished: {
    icon: Flag,
    action: 'Sefere git',
    detail: (minutes) => `varış ${formatDuration(minutes ?? 0)} geçti, sefer bitirilmedi`,
  },
  inactive: {
    icon: UserX,
    action: 'Şoför ata',
    detail: () => 'atanan şoförün hesabı pasif',
  },
  unassigned: { icon: UserX, action: 'Şoför ata', detail: () => 'şoför atanmadı' },
};

function AttentionRow({ item }: { item: Attention }) {
  const { icon: Icon, action, detail } = ATTENTION[item.kind];
  return (
    <div className="flex items-center gap-3 rounded-card border border-adm-line p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-btn bg-[#FEF3C7] text-[#92400E]">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {item.trip.originName} → {item.trip.destinationName}
        </p>
        <p className="text-xs text-adm-muted">
          {formatDayTime(item.trip.departureTime)} · {item.trip.plateNumber} ·{' '}
          {detail(item.minutes)}
        </p>
      </div>
      <Link
        href={
          item.kind === 'silent'
            ? `/operations/fleet?trip=${item.tripId}`
            : `/operations/trips?trip=${item.tripId}`
        }
        className="ops-link shrink-0 text-sm"
      >
        {action}
      </Link>
    </div>
  );
}

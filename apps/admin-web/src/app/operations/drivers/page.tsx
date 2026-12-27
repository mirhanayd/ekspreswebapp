import { PageHeader } from '@/components/ui';
import type { AdminTransport, DriverRecord } from '@/lib/admin-types';
import { adminApiJson, adminApiJsonOptional } from '@/lib/server-api';
import { isClosedTrip } from '@/lib/trip-status';
import { DriverAccounts, type DriverWork } from './DriverAccounts';

export const metadata = { title: 'Şoförler' };

export default async function DriversPage() {
  const [drivers, transport] = await Promise.all([
    adminApiJson<DriverRecord[]>('/admin/drivers'),
    adminApiJsonOptional<AdminTransport | null>('/admin/transport', null),
  ]);

  const now = Date.now();
  const work: Record<string, DriverWork> = {};
  const open = (transport?.trips ?? [])
    .filter((trip) => !isClosedTrip(trip.status) && new Date(trip.arrivalTime).getTime() >= now)
    .sort((a, b) => a.departureTime.localeCompare(b.departureTime));
  for (const trip of open) {
    if (!trip.driverId) continue;
    const current = work[trip.driverId];
    work[trip.driverId] = {
      trips: (current?.trips ?? 0) + 1,
      next: current?.next ?? {
        id: trip.id,
        departureTime: trip.departureTime,
        route: `${trip.originName} → ${trip.destinationName}`,
      },
    };
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operasyon"
        title="Şoförler"
        description={`${drivers.filter((driver) => driver.isActive).length} etkin hesap · şoförler hesap açamaz, yalnız siz açabilirsiniz.`}
      />
      <DriverAccounts drivers={drivers} work={work} />
    </div>
  );
}

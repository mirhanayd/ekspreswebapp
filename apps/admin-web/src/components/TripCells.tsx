import { TriangleAlert } from 'lucide-react';
import type { AdminTrip, DriverRecord } from '@/lib/admin-types';
import { formatClock, initials, isClosedTrip } from '@/lib/trip-status';
import { Avatar, OccupancyBar, StatusChip } from './ui';

/** Columns a list of trips has next to its first one; narrow lists show them under the route. */
export function TripHeadings({ first }: { first: string }) {
  return (
    <tr>
      <th scope="col">{first}</th>
      <th scope="col">Güzergâh</th>
      <th scope="col" className="trip-driver-col">
        Şoför
      </th>
      <th scope="col" className="trip-state-col">
        Doluluk
      </th>
      <th scope="col" className="trip-state-col">
        Durum
      </th>
    </tr>
  );
}

export const TRIP_COLUMNS = 5;

export function TripCells({
  trip,
  driver,
  late = false,
}: {
  trip: AdminTrip;
  driver?: DriverRecord;
  late?: boolean;
}) {
  const status = (
    <>
      <StatusChip status={trip.status} />
      {late ? <span className="text-xs text-[#92400E]">Kalkış saati geçti</span> : null}
    </>
  );
  const nobody = isClosedTrip(trip.status) ? (
    <span className="text-adm-muted">—</span>
  ) : (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-[#92400E]">
      <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
      Şoför atanmadı
    </span>
  );

  return (
    <>
      <td>
        <p className="font-medium">
          {trip.originName} → {trip.destinationName}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-adm-muted">
          <span className="plate">{trip.plateNumber}</span>
          varış {formatClock(trip.arrivalTime)}
          <span className="trip-state-line">
            {trip.soldSeats}/{trip.totalSeats} koltuk
          </span>
          <span className="trip-driver-line">
            {driver ? `${driver.firstName} ${driver.lastName}` : nobody}
          </span>
        </p>
        <div className="trip-state-line">
          <p className="mt-2 flex flex-wrap items-center gap-2">{status}</p>
        </div>
      </td>
      <td className="trip-driver-col">
        {driver ? (
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Avatar name={initials(driver.firstName, driver.lastName)} />
            {driver.firstName} {driver.lastName}
          </span>
        ) : (
          nobody
        )}
      </td>
      <td className="trip-state-col">
        <OccupancyBar sold={trip.soldSeats} total={trip.totalSeats} />
      </td>
      <td className="trip-state-col">
        <span className="flex flex-col items-start gap-1">{status}</span>
      </td>
    </>
  );
}

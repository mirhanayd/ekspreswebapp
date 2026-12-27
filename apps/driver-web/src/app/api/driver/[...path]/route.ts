import { NextRequest } from 'next/server';
import { ACCESS_TOKEN_COOKIE } from '@/lib/auth';
import { driverErrorResponse, driverJson } from '@/lib/server-auth';
import {
  BOARDING_STATUSES,
  DRIVER_TRIP_STEPS,
  getDriverStop,
  getDriverTrip,
  listDriverTrips,
  readJsonBody,
  recordDriverLocation,
  requireDriver,
  ServerError,
  updateDriverPassengerStatus,
  updateDriverTripStatus,
} from '@ekspres/database';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path: string[] }> };

async function statusFrom<T extends string>(
  request: NextRequest,
  allowed: readonly T[],
  message: string,
) {
  const { status } = await readJsonBody(request);
  const match = allowed.find((item) => item === status);
  if (!match) throw new ServerError(400, message);
  return match;
}

async function handler(request: NextRequest, context: Context) {
  try {
    const driver = await requireDriver(request.cookies.get(ACCESS_TOKEN_COOKIE)?.value);
    const [resource, tripId, section, itemId, ...rest] = (await context.params).path;
    const route = rest.length
      ? ''
      : `${request.method} ${resource}${tripId ? '/:trip' : ''}${section ? `/${section}` : ''}${itemId ? '/:id' : ''}`;

    switch (route) {
      case 'GET trips':
        return driverJson(await listDriverTrips(driver.id));
      case 'GET trips/:trip':
        return driverJson(await getDriverTrip(driver.id, tripId!));
      case 'GET trips/:trip/stops/:id':
        return driverJson(await getDriverStop(driver.id, tripId!, itemId!));
      case 'PATCH trips/:trip/status': {
        const status = await statusFrom(request, DRIVER_TRIP_STEPS, 'Sefer durumu geçersiz.');
        return driverJson(await updateDriverTripStatus(driver.id, tripId!, status));
      }
      case 'PATCH trips/:trip/passengers/:id': {
        const status = await statusFrom(request, BOARDING_STATUSES, 'Yolcu durumu geçersiz.');
        return driverJson(await updateDriverPassengerStatus(driver.id, tripId!, itemId!, status));
      }
      case 'POST trips/:trip/location':
        return driverJson(
          await recordDriverLocation(driver.id, tripId!, await readJsonBody(request)),
          201,
        );
      default:
        throw new ServerError(404, 'Endpoint bulunamadı.');
    }
  } catch (error) {
    return driverErrorResponse(error);
  }
}

export const GET = handler;
export const POST = handler;
export const PATCH = handler;

import { notificationService } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Alerts that never reached a lock screen and are still worth showing as an in-app banner. `live`
 * tells the app whether the passenger's bus is on the road, so it knows how often to ask.
 */
export async function GET(request: NextRequest) {
  try {
    const { id } = await requirePassenger(request);
    const [banners, live] = await Promise.all([
      notificationService.pendingInAppBanners(id),
      notificationService.hasTripUnderWay(id),
    ]);
    return json({ banners, live });
  } catch (error) {
    return errorResponse(error, 'notification operation');
  }
}

import { seatService } from '@ekspres/database';
import { getSessionUser } from '@/lib/session';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Open to everyone; a signed-in passenger also gets the seat they are holding on this trip. */
export async function GET(_request: Request, context: { params: Promise<{ tripId: string }> }) {
  try {
    const [{ tripId }, user] = await Promise.all([context.params, getSessionUser()]);
    return json(await seatService.getSeatMap(tripId, user?.id));
  } catch (error) {
    return errorResponse(error, 'seat operation');
  }
}

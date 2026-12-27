import { trackingService } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ ticketId: string }> },
) {
  try {
    const [principal, { ticketId }] = await Promise.all([
      requirePassenger(request),
      context.params,
    ]);
    return json(await trackingService.createRealtimeToken(ticketId, principal.id));
  } catch (error) {
    return errorResponse(error, 'tracking');
  }
}

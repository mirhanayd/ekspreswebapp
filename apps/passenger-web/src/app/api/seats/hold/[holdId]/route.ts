import { seatService } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ holdId: string }> },
) {
  try {
    const [principal, { holdId }] = await Promise.all([requirePassenger(request), context.params]);
    return json(await seatService.releaseHold(holdId, principal.id));
  } catch (error) {
    return errorResponse(error, 'seat operation');
  }
}

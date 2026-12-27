import { readJsonBody, seatService } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    return json(await seatService.createHold(await readJsonBody(request), principal.id));
  } catch (error) {
    return errorResponse(error, 'seat operation');
  }
}

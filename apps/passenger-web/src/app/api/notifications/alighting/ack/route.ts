import { notificationService, readJsonBody } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    const body = await readJsonBody(request);
    await notificationService.acknowledge(principal.id, body.ids);
    return json({ acknowledged: true });
  } catch (error) {
    return errorResponse(error, 'notification operation');
  }
}
